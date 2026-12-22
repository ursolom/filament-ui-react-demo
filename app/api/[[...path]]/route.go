package route

import (
	"net/http"

	"filament-ui-react-demo/internal/api"
)

// Single catch-all Go handler for the whole /api/* surface. Twelve
// individual route.go files plus the admin/app/gallery pages
// exceeded Vercel Hobby's 12 Serverless Functions limit; this one
// file is one function and internal/api.Dispatch routes internally
// on the exact same paths and methods.

func GET(w http.ResponseWriter, r *http.Request)     { api.Dispatch(w, r) }
func POST(w http.ResponseWriter, r *http.Request)    { api.Dispatch(w, r) }
func PUT(w http.ResponseWriter, r *http.Request)     { api.Dispatch(w, r) }
func PATCH(w http.ResponseWriter, r *http.Request)   { api.Dispatch(w, r) }
func DELETE(w http.ResponseWriter, r *http.Request)  { api.Dispatch(w, r) }
func HEAD(w http.ResponseWriter, r *http.Request)    { api.Dispatch(w, r) }
func OPTIONS(w http.ResponseWriter, r *http.Request) { api.Dispatch(w, r) }
