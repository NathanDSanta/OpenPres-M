//! Programs the Manager starts (the browser through xdg-open, the server) get the system's
//! environment, not the Linux AppImage's: see `outside_appimage`.

/// Takes the AppImage's entries out of `cmd`'s environment (nothing outside an AppImage).
pub fn for_other_program(cmd: &mut std::process::Command) {
    for (name, value) in outside_appimage(|name| std::env::var(name).ok()) {
        match value {
            Some(value) => cmd.env(name, value),
            None => cmd.env_remove(name),
        };
    }
}

/// Variables the AppImage's launcher and its hooks point at the AppImage's own libraries and
/// plugins (only those entries go).
const APPIMAGE_LISTS: &[&str] = &[
    "LD_LIBRARY_PATH", "PATH", "XDG_DATA_DIRS", "PYTHONPATH", "PERLLIB", "GSETTINGS_SCHEMA_DIR", "QT_PLUGIN_PATH",
    "GST_PLUGIN_SYSTEM_PATH", "GST_PLUGIN_SYSTEM_PATH_1_0", "GST_PLUGIN_PATH_1_0", "GI_TYPELIB_PATH", "GTK_PATH", "GIO_MODULE_DIR",
];
/// Variables only the AppImage sets (they go).
const APPIMAGE_OWN: &[&str] = &[
    "GST_PLUGIN_SCANNER_1_0", "GST_PTP_HELPER_1_0", "GST_REGISTRY_REUSE_PLUGIN_SCANNER", "GTK_EXE_PREFIX", "GTK_DATA_PREFIX",
    "GTK_IM_MODULE_FILE", "GDK_PIXBUF_MODULE_FILE", "GTK_THEME", "APPDIR", "APPIMAGE", "ARGV0", "OWD",
];

/// Inside the Linux AppImage (`APPDIR` set): what another program's environment needs changed,
/// as (name, the value without the AppImage's entries, or None to remove it). Started with
/// them, a program of the system would load the AppImage's older libraries: bash (xdg-open is
/// a shell script) then fails with "undefined symbol: rl_trim_arg_from_keyseq".
pub fn outside_appimage(get: impl Fn(&str) -> Option<String>) -> Vec<(&'static str, Option<String>)> {
    let Some(appdir) = get("APPDIR").filter(|d| !d.trim_matches('/').is_empty()) else {
        return Vec::new();
    };
    let appdir = appdir.trim_end_matches('/').to_string();
    let ours = |entry: &str| entry == appdir || entry.starts_with(&format!("{appdir}/"));
    let mut changes = Vec::new();
    for name in APPIMAGE_LISTS {
        let Some(value) = get(name) else { continue };
        let kept: Vec<&str> = value.split(':').filter(|e| !e.is_empty() && !ours(e)).collect();
        if kept.join(":") != value {
            changes.push((*name, (!kept.is_empty()).then(|| kept.join(":"))));
        }
    }
    for name in APPIMAGE_OWN {
        if get(name).is_some() {
            changes.push((*name, None));
        }
    }
    changes
}

#[cfg(test)]
mod tests {
    use super::outside_appimage;
    use std::collections::HashMap;

    #[test]
    fn other_programs_get_the_systems_environment_back() {
        let env: HashMap<&str, &str> = HashMap::from([
            ("APPDIR", "/tmp/.mount_OpenPrXyz"),
            // As the AppImage's launcher writes them: its own entries, then what there was.
            ("LD_LIBRARY_PATH", "/tmp/.mount_OpenPrXyz/usr/lib/:/tmp/.mount_OpenPrXyz/usr/lib/x86_64-linux-gnu/:"),
            ("PATH", "/tmp/.mount_OpenPrXyz/usr/bin/:/tmp/.mount_OpenPrXyz/usr/sbin/:/usr/local/bin:/usr/bin"),
            ("XDG_DATA_DIRS", "/tmp/.mount_OpenPrXyz/usr/share:/usr/share:/usr/local/share"),
            ("GIO_MODULE_DIR", "/tmp/.mount_OpenPrXyz//usr/lib/gio/modules"),
            ("GTK_THEME", "Adwaita:dark"),
            ("APPIMAGE", "/home/ana/OpenPres.AppImage"),
            // Not the AppImage's: untouched.
            ("GTK_PATH", "/usr/lib/gtk-3.0"),
            ("HOME", "/home/ana"),
        ]);
        let mut changes = outside_appimage(|name| env.get(name).map(|v| v.to_string()));
        changes.sort();
        assert_eq!(
            changes,
            vec![
                ("APPDIR", None),
                ("APPIMAGE", None),
                ("GIO_MODULE_DIR", None),
                ("GTK_THEME", None),
                ("LD_LIBRARY_PATH", None),
                ("PATH", Some("/usr/local/bin:/usr/bin".to_string())),
                ("XDG_DATA_DIRS", Some("/usr/share:/usr/local/share".to_string())),
            ]
        );
        // Outside an AppImage, nothing changes.
        assert!(outside_appimage(|name| (name != "APPDIR").then(|| env.get(name).map(|v| v.to_string())).flatten()).is_empty());
    }
}
