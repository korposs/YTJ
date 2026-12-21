using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

// The local GNU build needs the WebView2 loader next to the executable.
// MSVC builds on GitHub use the statically linked loader instead.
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
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "YopsToJmehel", "Portable", Assembly.GetExecutingAssembly().ManifestModule.ModuleVersionId.ToString("N"));
            Directory.CreateDirectory(folder);
            string exe;
            using (var mutex = new System.Threading.Mutex(false, @"Local\YopsToJmehelPortable040")) {
                try { mutex.WaitOne(); } catch (System.Threading.AbandonedMutexException) {}
                try {
                    Materialize(folder, "WebView2-LICENSE.txt");
                    Materialize(folder, "WebView2-NOTICE.txt");
                    Materialize(folder, "WebView2Loader.dll");
                    exe = Materialize(folder, "YopsToJmehel.exe");
                } finally { mutex.ReleaseMutex(); }
            }
            Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = folder, UseShellExecute = false });
        } catch (Exception e) {
            MessageBox.Show("Не удалось запустить приложение. " + e.Message, "YopsToJmehel");
        }
    }
}
