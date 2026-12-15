import type { OpenSetupState } from "@penria/schema";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";
import { SetupWizard } from "./setup-wizard";

export default function SetupWizardIsland({
  page,
  initialState,
}: {
  page: PageData;
  initialState: OpenSetupState;
}) {
  return (
    <AdminAppProvider page={page} variant="setup">
      <SetupWizard initialState={initialState} />
    </AdminAppProvider>
  );
}
