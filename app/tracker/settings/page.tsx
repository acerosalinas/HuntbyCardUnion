import { requireTrackerAdminOrRedirect } from "@/lib/tracker/auth";
import { loadTrackerData } from "@/lib/tracker/data";
import { linkableAdmins } from "@/lib/tracker/linkableAdmins";
import { SettingsForm } from "@/components/tracker/SettingsForm";

export const dynamic = "force-dynamic";

export default async function TrackerSettingsPage() {
  const admin = await requireTrackerAdminOrRedirect();
  const { settings } = await loadTrackerData(admin.id);
  const admins = admin.role === "SUPER_ADMIN" ? await linkableAdmins(admin.id) : [];
  return <SettingsForm settings={settings} admins={admins} />;
}
