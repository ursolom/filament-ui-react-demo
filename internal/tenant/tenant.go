// Package tenant holds the organization (tenant) identifiers shared
// by auth and the demo store, so the two can never drift apart.
//
// Every record, notification and auth user belongs to exactly one
// organization. Records written before tenant isolation existed
// carry no organizationId; they belong to DefaultID, which is also
// the seeded demo account's organization (backward compatibility:
// the demo login keeps seeing exactly the data it always saw).
// SecondID is the second seeded organization, with its own user
// and records, so isolation is exercised by real seeded data
// rather than only by test fixtures.
package tenant

const (
	// DefaultID is the original demo organization (team_1, Acme).
	DefaultID = "team_1"
	// SecondID is the second seeded organization (team_2, Globex).
	SecondID = "team_2"
	// Field is the record field carrying the organization id.
	Field = "organizationId"
)

// Normalize returns org, or DefaultID for an empty organization
// (a legacy record/session that predates tenant isolation).
func Normalize(org string) string {
	if org == "" {
		return DefaultID
	}
	return org
}

// Of returns the organization a record belongs to: its
// organizationId field, or DefaultID when the field is absent
// (legacy data). A teams record is its own organization when it
// carries no explicit field.
func Of(collection string, rec map[string]any) string {
	if rec != nil {
		if org, ok := rec[Field].(string); ok && org != "" {
			return org
		}
		if collection == "teams" {
			if id, ok := rec["id"].(string); ok && id != "" {
				return id
			}
		}
	}
	return DefaultID
}
