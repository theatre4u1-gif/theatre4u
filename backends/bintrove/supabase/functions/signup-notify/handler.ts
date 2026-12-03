// signup-notify caller authorization (proposed v12). Pure logic with injected lookups so it can
// be unit-tested; index.ts wires it to Supabase.
//
// Deployed v11 accepted any anonymous request and, on the team-member path, emailed any
// caller-supplied address with caller-supplied org name/role (an open relay under BinTrove's
// verified domain, plus an alert to the admin inbox). v12 accepts only:
//   - internal callers (signup trigger and 5-minute sweep) presenting x-internal-secret, and
//   - signed-in users, who may only act on their own org (director path) or receive their own
//     "You're in" email for an org they actually belong to (team path).
import { bearerToken, hasInternalSecret, UUID_RE } from '../_shared/internal-auth.ts';

export type Caller = { kind: 'internal' } | { kind: 'user'; userId: string; email: string | null };

export interface AuthDeps {
  internalSecret: string | undefined;
  /** Resolve a user access token to the signed-in user, or null (anon key, expired, forged). */
  getUser(token: string): Promise<{ id: string; email: string | null } | null>;
}

export async function identifyCaller(req: Request, d: AuthDeps): Promise<Caller | null> {
  if (hasInternalSecret(req, d.internalSecret)) return { kind: 'internal' };
  const tok = bearerToken(req);
  if (!tok) return null;
  try {
    const u = await d.getUser(tok);
    return u ? { kind: 'user', userId: u.id, email: u.email } : null;
  } catch { return null; }
}

/** Director path: internal callers may name any org; a user only their own org (id or owner_id). */
export function mayNotifyForOrg(caller: Caller, org: { id: string; owner_id?: string | null }): boolean {
  if (caller.kind === 'internal') return true;
  return org.id === caller.userId || (!!org.owner_id && org.owner_id === caller.userId);
}

/** Director path lookup rules: users must give org_id (email lookup is internal-only). */
export function directorLookup(caller: Caller, body: any): { org_id?: string; org_email?: string } | null {
  const org_id = typeof body?.org_id === 'string' && UUID_RE.test(body.org_id) ? body.org_id : undefined;
  if (caller.kind === 'user') return org_id ? { org_id } : null;
  const org_email = typeof body?.org_email === 'string' ? body.org_email : undefined;
  return org_id || org_email ? { org_id, org_email } : null;
}

export type Membership = { org_id: string; role: string | null; org_name: string | null; signup_domain: string | null; vertical: string | null };

export type TeamTarget =
  | { ok: true; to: string; userId: string | null; orgId: string | null; orgName: string | null; role: string; signup_domain?: string; vertical?: string }
  | { ok: false; status: number; error: string };

/**
 * Team path. Internal callers keep today's behaviour (the trigger reads these values from the
 * database). A user caller can only ever email themselves, and only for a membership that exists;
 * org name, role and brand come from the database, never from the request body.
 */
export async function resolveTeamTarget(
  caller: Caller, body: any, getMembership: (userId: string) => Promise<Membership | null>,
): Promise<TeamTarget> {
  if (caller.kind === 'internal') {
    const to = typeof body?.org_email === 'string' ? body.org_email : '';
    if (!to) return { ok: false, status: 400, error: 'org_email required' };
    return { ok: true, to, userId: null, orgId: null, orgName: body.team_org_name ?? null, role: body.team_role || 'crew',
      signup_domain: body.team_signup_domain, vertical: body.team_vertical };
  }
  if (!caller.email) return { ok: false, status: 403, error: 'forbidden' };
  const m = await getMembership(caller.userId);
  if (!m) return { ok: false, status: 403, error: 'forbidden' };
  return { ok: true, to: caller.email, userId: caller.userId, orgId: m.org_id, orgName: m.org_name, role: m.role || 'crew',
    signup_domain: m.signup_domain ?? undefined, vertical: m.vertical ?? undefined };
}
