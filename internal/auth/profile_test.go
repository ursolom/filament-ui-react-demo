package auth

import (
	"errors"
	"testing"
)

// TestUpdateProfile covers the edit-profile rules: name-only
// needs no password, email/password changes re-authenticate,
// email stays unique, and the new credentials actually log in.
func TestUpdateProfile(t *testing.T) {
	s := newMemoryStore()
	user, err := s.register("Pat", "pat@example.com", "old-password-1")
	if err != nil {
		t.Fatalf("register: %v", err)
	}

	// Name-only change without a password.
	updated, err := s.updateProfile(user.ID, ProfileUpdate{
		Name: "Patricia", Email: "pat@example.com",
	})
	if err != nil || updated.Name != "Patricia" {
		t.Fatalf("name-only update=%+v err=%v", updated, err)
	}

	// Email change without/with wrong current password is refused
	// and changes nothing.
	for _, current := range []string{"", "wrong-password"} {
		if _, err := s.updateProfile(user.ID, ProfileUpdate{
			Name: "Patricia", Email: "patricia@example.com",
			CurrentPassword: current,
		}); !errors.Is(err, ErrCurrentPassword) {
			t.Fatalf("email change current=%q err=%v, want ErrCurrentPassword",
				current, err)
		}
	}
	if _, ok := s.authenticate("pat@example.com", "old-password-1"); !ok {
		t.Fatal("refused email change broke the original login")
	}

	// Password change with the correct current password; the old
	// password stops working, the new one logs in.
	if _, err := s.updateProfile(user.ID, ProfileUpdate{
		Name: "Patricia", Email: "patricia@example.com",
		CurrentPassword: "old-password-1", NewPassword: "new-password-2",
	}); err != nil {
		t.Fatalf("credential update: %v", err)
	}
	if _, ok := s.authenticate("pat@example.com", "old-password-1"); ok {
		t.Fatal("old email still logs in after email change")
	}
	if _, ok := s.authenticate("patricia@example.com", "old-password-1"); ok {
		t.Fatal("old password still logs in after password change")
	}
	if _, ok := s.authenticate("patricia@example.com", "new-password-2"); !ok {
		t.Fatal("new email+password do not log in")
	}

	// Another account's email is taken; invalid fields are 400s;
	// a vanished account is ErrUserNotFound.
	if _, err := s.updateProfile(user.ID, ProfileUpdate{
		Name: "Patricia", Email: DemoEmail,
		CurrentPassword: "new-password-2",
	}); !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("taken email err=%v, want ErrEmailTaken", err)
	}
	if _, err := s.updateProfile(user.ID, ProfileUpdate{
		Name: "", Email: "patricia@example.com",
	}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("empty name err=%v, want ErrInvalidInput", err)
	}
	if _, err := s.updateProfile(user.ID, ProfileUpdate{
		Name: "Patricia", Email: "patricia@example.com",
		CurrentPassword: "new-password-2", NewPassword: "short",
	}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("short password err=%v, want ErrInvalidInput", err)
	}
	if _, err := s.updateProfile("user_missing", ProfileUpdate{
		Name: "Ghost", Email: "ghost@example.com",
	}); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("missing user err=%v, want ErrUserNotFound", err)
	}
}
