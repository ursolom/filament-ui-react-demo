package auth

// Profile updates for the signed-in user (edit-profile page).
//
// Before this existed the demo's edit-profile form only mutated
// the local store: name/email reverted to the server account on
// the next session reconciliation, the login email never changed,
// and the password fields were silently ignored behind a
// "Profile saved" toast. UpdateProfile is the real write.
//
// Rules: name/email are validated exactly as at Register; the
// email must stay unique across accounts; changing the email
// (the login identifier) or the password requires the current
// password, so a hijacked session alone cannot lock the owner
// out. A name-only change needs no password.

import (
	"context"
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

// ErrCurrentPassword marks a missing/incorrect current password
// on an email or password change. Client-safe.
var ErrCurrentPassword = errors.New("current password is incorrect")

// ErrUserNotFound marks a profile update for a vanished account.
var ErrUserNotFound = errors.New("user not found")

// ProfileUpdate is one edit-profile submission. NewPassword
// empty means "keep the current password".
type ProfileUpdate struct {
	Name            string
	Email           string
	CurrentPassword string
	NewPassword     string
}

// UpdateProfile applies an edit-profile submission for userID
// (from the verified session, never the request body) and
// returns the updated user.
func UpdateProfile(userID string, update ProfileUpdate) (User, error) {
	return store().updateProfile(userID, update)
}

func (s *userStore) updateProfile(userID string, update ProfileUpdate) (User, error) {
	name := strings.TrimSpace(update.Name)
	email := normalizeEmail(update.Email)
	addr, addrErr := mail.ParseAddress(email)
	switch {
	case name == "":
		return User{}, fmt.Errorf("%w: name is required", ErrInvalidInput)
	case len(name) > 200:
		return User{}, fmt.Errorf("%w: name is too long", ErrInvalidInput)
	case len(email) > 254 || addrErr != nil || addr.Address != email:
		return User{}, fmt.Errorf("%w: a valid email is required", ErrInvalidInput)
	case update.NewPassword != "" && len(update.NewPassword) < 8:
		return User{}, fmt.Errorf(
			"%w: password must be at least 8 characters", ErrInvalidInput)
	case len(update.NewPassword) > 4096:
		return User{}, fmt.Errorf("%w: password is too long", ErrInvalidInput)
	}

	current, ok := s.findByID(userID)
	if !ok {
		return User{}, ErrUserNotFound
	}
	// Credential changes re-authenticate: email is the login
	// identifier, and a new password locks the old one out.
	if email != current.Email || update.NewPassword != "" {
		if update.CurrentPassword == "" ||
			!VerifyPassword(update.CurrentPassword, current.PasswordHash) {
			return User{}, ErrCurrentPassword
		}
	}
	hash := current.PasswordHash
	if update.NewPassword != "" {
		var err error
		hash, err = HashPassword(update.NewPassword)
		if err != nil {
			return User{}, err
		}
	}

	if s.pool != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		var updated User
		err := s.pool.QueryRow(ctx,
			`UPDATE auth_users SET name = $2, email = $3, password_hash = $4
			 WHERE id = $1
			 RETURNING id, email, name, organization_id, password_hash, created_at`,
			userID, name, email, hash).Scan(
			&updated.ID, &updated.Email, &updated.Name,
			&updated.OrganizationID, &updated.PasswordHash, &updated.CreatedAt)
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				return User{}, ErrEmailTaken
			}
			return User{}, err
		}
		return updated, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	stored, ok := s.byID[userID]
	if !ok {
		return User{}, ErrUserNotFound
	}
	if owner, exists := s.byEmail[email]; exists && owner.ID != userID {
		return User{}, ErrEmailTaken
	}
	delete(s.byEmail, stored.Email)
	stored.Name = name
	stored.Email = email
	stored.PasswordHash = hash
	s.byEmail[email] = stored
	return *stored, nil
}
