package store

import (
	"testing"
	"time"
)

// TestNotificationsAreUserScoped: bell items are personal — a
// same-tenant colleague and the other tenant's user see none of
// user_1's, cannot mark them read or delete them, and marking
// read stamps the real time instead of a seed constant.
func TestNotificationsAreUserScoped(t *testing.T) {
	Reset(DefaultOrganizationID)
	Reset(SecondOrganizationID)

	if got := Notifications(DefaultOrganizationID, "user_2", false, 0); len(got) != 0 {
		t.Fatalf("same-tenant colleague notifications=%d, want 0", len(got))
	}
	if got := Notifications(DefaultOrganizationID, "", false, 0); len(got) != 0 {
		t.Fatalf("empty-user notifications=%d, want 0", len(got))
	}
	if got := Notifications(SecondOrganizationID, "user_2", false, 0); len(got) != 1 {
		t.Fatalf("globex notifications=%d, want 1", len(got))
	}

	unread := Notifications(DefaultOrganizationID, "user_1", true, 0)
	if len(unread) == 0 {
		t.Fatal("seed has no unread notifications for user_1")
	}
	first, _ := unread[0].(map[string]any)
	id, _ := first["id"].(string)
	if MarkNotificationRead(DefaultOrganizationID, "user_2", id) {
		t.Fatal("colleague marked another user's notification read")
	}
	if DeleteNotification(DefaultOrganizationID, "user_2", id) {
		t.Fatal("colleague deleted another user's notification")
	}
	if DeleteNotification(SecondOrganizationID, "user_2", id) {
		t.Fatal("other tenant deleted user_1's notification")
	}

	before := time.Now().UTC().Add(-time.Minute)
	if !MarkNotificationRead(DefaultOrganizationID, "user_1", id) {
		t.Fatal("owner could not mark own notification read")
	}
	stamped, _ := first["readAt"].(string)
	parsed, err := time.Parse("2006-01-02T15:04:05.000Z", stamped)
	if err != nil || parsed.Before(before) || parsed.After(time.Now().UTC().Add(time.Minute)) {
		t.Fatalf("readAt=%q parsed=%v err=%v, want ~now", stamped, parsed, err)
	}

	if !DeleteNotification(DefaultOrganizationID, "user_1", id) {
		t.Fatal("owner could not delete own notification")
	}
	if DeleteNotification(DefaultOrganizationID, "user_1", id) {
		t.Fatal("second delete reported success")
	}
	if got := Notifications(DefaultOrganizationID, "user_1", false, 0); len(got) != 11 {
		t.Fatalf("notifications after delete=%d, want 11", len(got))
	}
	Reset(DefaultOrganizationID)
	Reset(SecondOrganizationID)
}

// TestSearchScopedDedupesCollections: repeating a collection in
// ?collections= returns each hit once, not once per repetition.
func TestSearchScopedDedupesCollections(t *testing.T) {
	Reset(DefaultOrganizationID)
	single, err := SearchScoped(DefaultOrganizationID, "a", 5, []string{"brands"})
	if err != nil || len(single) == 0 {
		t.Fatalf("single search hits=%d err=%v", len(single), err)
	}
	repeated, err := SearchScoped(DefaultOrganizationID, "a", 5,
		[]string{"brands", "brands", "brands"})
	if err != nil {
		t.Fatalf("repeated search err=%v", err)
	}
	if len(repeated) != len(single) {
		t.Fatalf("repeated collections hits=%d, want %d (deduped)",
			len(repeated), len(single))
	}
	seen := map[string]bool{}
	for _, hit := range repeated {
		key := hit.Collection + "/" + hit.ID
		if seen[key] {
			t.Fatalf("duplicate hit %s", key)
		}
		seen[key] = true
	}
}
