import { useEffect, useRef, useState } from "react";
import { Lock, LockOpen } from "lucide-react";
import { systemApi } from "@/api";
import MacrosTab from "@/components/settings/Macros";
import { useDialogs } from "@/state/Dialogs";
import { useManager } from "@/state/Manager";
import "@/styles/Settings.css";

/**
 * Macros, for every mode: anyone sees and runs them. Outside Admin mode, changing them takes
 * the admin password, and leaving the page locks them again.
 */
export default function Macros() {
  const { mode } = useManager();
  const { prompt, notify } = useDialogs();
  const [unlocked, setUnlocked] = useState(false);
  // Logged in as the admin here (to log out again when leaving).
  const ours = useRef(false);
  const relock = () => {
    if (!ours.current) return;
    ours.current = false;
    // After the last change has been saved.
    window.setTimeout(() => void systemApi.logout("admin").catch(() => undefined), 1000);
  };
  useEffect(() => relock, []);

  const unlock = async () => {
    try {
      if (!(await systemApi.authStatus()).admin) {
        const password = await prompt({ title: "Change macros", label: "Admin password", password: true, confirmLabel: "Unlock" });
        if (password === null) return;
        await systemApi.login(password, "admin");
        ours.current = true;
      }
      setUnlocked(true);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Wrong password.");
    }
  };

  const lock = () => {
    setUnlocked(false);
    relock();
  };

  const admin = mode === "admin";
  const editable = admin || unlocked;
  return (
    <section className="page">
      <div className="page-scroll">
        <MacrosTab
          key={String(editable)}
          readOnly={!editable}
          actions={
            !admin &&
            (unlocked ? (
              <button className="btn btn-small" onClick={lock} title="Lock them again">
                <LockOpen size={14} /> Done
              </button>
            ) : (
              <button className="btn btn-small" onClick={() => void unlock()} title="Change them (admin password)">
                <Lock size={14} /> Change
              </button>
            ))
          }
        />
      </div>
    </section>
  );
}
