using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

// The launcher exits after starting Rust so an approved update can replace it.
class Portable {
    static string Digest(Stream input) {
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "");
    }

    static string Materialize(string folder, string name) {
        string path = Path.Combine(folder, name);
        using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)) {
            string expected = Digest(source);
            if (File.Exists(path)) {
                using (var existing = File.OpenRead(path)) {
                    if (Digest(existing) == expected) return path;
                }
            }
            source.Position = 0;
            string temp = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".tmp");
            try {
                using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write))
                    source.CopyTo(output);
                if (File.Exists(path)) File.Replace(temp, path, null);
                else File.Move(temp, path);
            } finally { if (File.Exists(temp)) File.Delete(temp); }
        }
        return path;
    }

    [STAThread]
    static void Main() {
        try {
            int previous;
            if (int.TryParse(Environment.GetEnvironmentVariable("YTJ_WAIT_PID"), out previous)) {
                try {
                    using (var old = Process.GetProcessById(previous)) {
                        if (!old.WaitForExit(15000)) throw new Exception("Закройте предыдущую версию через трей.");
                    }
                } catch (ArgumentException) { }
            }
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "YopsToJmehel", "Portable", Assembly.GetExecutingAssembly().ManifestModule.ModuleVersionId.ToString("N"));
            Directory.CreateDirectory(folder);
            string exe;
            using (var mutex = new System.Threading.Mutex(false, @"Local\YopsToJmehelPortable040")) {
                try { mutex.WaitOne(); } catch (System.Threading.AbandonedMutexException) {}
                try {
#if !STATIC_WEBVIEW
                    Materialize(folder, "WebView2-LICENSE.txt");
                    Materialize(folder, "WebView2-NOTICE.txt");
                    Materialize(folder, "WebView2Loader.dll");
#endif
                    exe = Materialize(folder, "YopsToJmehel.exe");
                } finally { mutex.ReleaseMutex(); }
            }
            var start = new ProcessStartInfo(exe) { WorkingDirectory = folder, UseShellExecute = false };
            start.EnvironmentVariables.Remove("YTJ_WAIT_PID");
            start.EnvironmentVariables["YTJ_LAUNCHER"] = Application.ExecutablePath;
            using (var file = File.OpenRead(Application.ExecutablePath))
                start.EnvironmentVariables["YTJ_LAUNCHER_HASH"] = Digest(file);
            Process.Start(start);
        } catch (Exception e) {
            MessageBox.Show("Не удалось запустить приложение. " + e.Message, "YopsToJmehel");
        }
    }
}
