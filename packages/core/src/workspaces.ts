// A dónde va cada persona después de entrar. Es una decisión de producto (02 §5.3),
// así que vive en un solo lugar y tiene test.
export type Workspace = {
  user_id: string | null;
  aal: string;
  has_profile: boolean;
  has_phone: boolean;
  platform_role: string | null;
  staff: { gym_id: string; gym_name: string; slug: string; role: string }[];
  memberships: {
    gym_id: string;
    gym_name: string;
    slug: string;
    gym_member_id: string;
  }[];
};

export function homeFor(workspace: Workspace | null): string {
  if (!workspace || !workspace.has_profile) return "/onboarding";
  if (workspace.staff.length > 0)
    return workspace.aal === "aal2" ? "/panel" : "/seguridad/mfa";
  return "/inicio";
}
