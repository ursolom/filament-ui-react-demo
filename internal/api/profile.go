package api

// Edit-profile endpoint:
//
//	PATCH /api/auth/profile   {name, email, currentPassword,
//	                           password, passwordConfirmation}
//
// Authenticated like every data endpoint (Dispatch session check;
// deliberately NOT in isPublic, unlike login/register/session).
// The account updated is the session's user — an id in the body
// is ignored. Name-only changes need no password; changing the
// email or password requires the current password (see
// internal/auth/profile.go). The response is the updated user,
// same shape as login/session.

import (
	"errors"
	"net/http"
	"strings"

	"filament-ui-react-demo/internal/auth"
	"filament-ui-react-demo/internal/httpx"
)

func authProfile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name                 string `json:"name"`
		Email                string `json:"email"`
		CurrentPassword      string `json:"currentPassword"`
		Password             string `json:"password"`
		PasswordConfirmation string `json:"passwordConfirmation"`
	}
	if err := httpx.DecodeLimit(r, &body, authBodyLimit); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid request body"})
		return
	}
	if body.Password != "" && body.Password != body.PasswordConfirmation {
		httpx.JSON(w, 400, map[string]string{
			"error": "password confirmation does not match"})
		return
	}
	user, err := auth.UpdateProfile(userID(r), auth.ProfileUpdate{
		Name:            body.Name,
		Email:           body.Email,
		CurrentPassword: body.CurrentPassword,
		NewPassword:     body.Password,
	})
	switch {
	case errors.Is(err, auth.ErrEmailTaken):
		httpx.JSON(w, 409, map[string]string{"error": "email already registered"})
	case errors.Is(err, auth.ErrCurrentPassword):
		httpx.JSON(w, 403, map[string]string{"error": err.Error()})
	case errors.Is(err, auth.ErrUserNotFound):
		httpx.JSON(w, 401, map[string]string{"error": "unauthorized"})
	case errors.Is(err, auth.ErrInvalidInput):
		msg := strings.TrimPrefix(err.Error(), auth.ErrInvalidInput.Error()+": ")
		httpx.JSON(w, 400, map[string]string{"error": msg})
	case err != nil:
		httpx.JSON(w, 500, map[string]string{"error": "could not update profile"})
	default:
		httpx.JSON(w, 200, map[string]any{"user": user})
	}
}
