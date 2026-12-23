using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Michiamp
{
    /// <summary>
    /// Finds, downloads and starts new versions. Each release on GitHub has a small text file (Michiamp-update.txt):
    /// the first line is its signature, and the rest says the version and the size and SHA-256 of the installer.
    /// Nothing is run unless the signature matches a key in UpdateKey.cs, so the files cannot be changed on the way
    /// or on GitHub. It sends nothing about the user.
    /// </summary>
    internal sealed class Updater
    {
        public const string FileName = "Michiamp-update.txt";
        public const string Project = "https://github.com/bergoblin/michiamp";
        private const int MaxInfo = 4096;
        private const long MaxSetup = 400L * 1024 * 1024;

        internal sealed class Release
        {
            public Version Version;
            public string Text;       // the version as written: 0.9.6
            public string File;
            public long Size;
            public string Sha256;
        }

        private static readonly Regex VersionRx = new Regex(@"^\d{1,4}(\.\d{1,4}){2,3}\z");
        private static readonly Regex HashRx = new Regex(@"^[0-9a-f]{64}\z");

        private readonly string _folder;    // where the installer is downloaded
        private readonly string _source;    // tests: a folder with the files of a release, instead of GitHub
        private readonly string[] _keys;
        private readonly HttpClient _http;

        public Updater(string folder, string source, params string[] keys)
        {
            _folder = folder;
            _source = source;
            _keys = keys;
            _http = new HttpClient();
            _http.Timeout = Timeout.InfiniteTimeSpan;          // each step has its own limit
            _http.DefaultRequestHeaders.UserAgent.ParseAdd("Michiamp");
        }

        /// <summary>The newest published version. Throws if it cannot be read or its signature is not right.</summary>
        public async Task<Release> LatestAsync(CancellationToken cancel)
        {
            using (var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel))
            {
                limit.CancelAfter(TimeSpan.FromSeconds(30));
                using (Stream st = (await OpenAsync(Project + "/releases/latest/download/" + FileName, FileName, limit.Token)).Item1)
                {
                    var data = new MemoryStream();
                    var buf = new byte[MaxInfo + 1];
                    int n;
                    while ((n = await st.ReadAsync(buf, 0, buf.Length, limit.Token)) > 0)
                    {
                        data.Write(buf, 0, n);
                        if (data.Length > MaxInfo) throw new InvalidDataException("Too long");
                    }
                    return Read(data.ToArray(), _keys);
                }
            }
        }

        /// <summary>Checks the signature and reads the file.</summary>
        public static Release Read(byte[] file, params string[] keys)
        {
            int end = Array.IndexOf(file, (byte)'\n');
            if (end <= 0) throw new InvalidDataException("No signature");
            byte[] signature = Convert.FromBase64String(Encoding.ASCII.GetString(file, 0, end).Trim());
            if (!Array.Exists(keys, k => k.Length > 0 && Signed(file, end + 1, signature, k)))
                throw new CryptographicException("Wrong signature");
            var d = new Dictionary<string, string>();
            foreach (string line in Encoding.ASCII.GetString(file, end + 1, file.Length - end - 1).Split('\n'))
            {
                int i = line.IndexOf('=');
                if (i > 0) d[line.Substring(0, i)] = line.Substring(i + 1).Trim();
            }
            var r = new Release { Text = d["version"], File = d["file"], Sha256 = d["sha256"] };
            if (d["app"] != "Michiamp" || !VersionRx.IsMatch(r.Text) || !HashRx.IsMatch(r.Sha256) ||
                r.File != "Michiamp-" + r.Text + "-setup.exe" ||
                !long.TryParse(d["size"], NumberStyles.None, CultureInfo.InvariantCulture, out r.Size) || r.Size <= 0 || r.Size > MaxSetup)
                throw new InvalidDataException("Not valid");
            r.Version = Parse(r.Text);
            return r;
        }

        private static bool Signed(byte[] file, int start, byte[] signature, string key)
        {
            using (ECDsa ec = ECDsa.Create())
            {
                int used;
                ec.ImportSubjectPublicKeyInfo(Convert.FromBase64String(key), out used);
                return ec.VerifyData(file, start, file.Length - start, signature, HashAlgorithmName.SHA256);
            }
        }

        /// <summary>Version with its four parts, so 0.9.5 and 0.9.5.0 are the same.</summary>
        public static Version Parse(string text)
        {
            Version v;
            if (!Version.TryParse((text ?? "").Split('+', '-')[0], out v)) return new Version(0, 0, 0, 0);
            return new Version(v.Major, v.Minor, Math.Max(0, v.Build), Math.Max(0, v.Revision));
        }

        /// <summary>Downloads the installer and checks it. Returns its path; there is no file left if something fails.</summary>
        public async Task<string> DownloadAsync(Release r, Action<long> progress, CancellationToken cancel)
        {
            Clean();
            Directory.CreateDirectory(_folder);
            string path = Path.Combine(_folder, r.File);
            try
            {
                using (var stall = CancellationTokenSource.CreateLinkedTokenSource(cancel))
                {
                    var wait = TimeSpan.FromSeconds(45);       // without receiving anything
                    stall.CancelAfter(wait);
                    var from = await OpenAsync(Project + "/releases/download/v" + r.Text + "/" + r.File, r.File, stall.Token);
                    using (Stream st = from.Item1)
                    using (var to = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        if (from.Item2 > 0 && from.Item2 != r.Size) throw new InvalidDataException("Wrong size");
                        var buf = new byte[81920];
                        long done = 0;
                        int n;
                        while ((n = await st.ReadAsync(buf, 0, buf.Length, stall.Token)) > 0)
                        {
                            stall.CancelAfter(wait);
                            done += n;
                            if (done > r.Size) throw new InvalidDataException("Wrong size");
                            await to.WriteAsync(buf, 0, n, stall.Token);
                            progress(done);
                        }
                    }
                }
                using (OpenChecked(path, r)) return path;
            }
            catch
            {
                Clean();
                throw;
            }
        }

        /// <summary>Starts the installer. It waits for Michiamp to close, and opens the new version with these options.</summary>
        public static void Install(string path, Release r, string options)
        {
            // Checked again, and nobody can change the file between the check and the start
            using (OpenChecked(path, r))
            {
                var p = new ProcessStartInfo(path, "/SILENT /SUPPRESSMSGBOXES /NORESTART /UPDATE=1 " + options);
                p.UseShellExecute = false;
                p.WorkingDirectory = Path.GetTempPath();
                using (Process.Start(p)) { }
            }
        }

        private static FileStream OpenChecked(string path, Release r)
        {
            var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            try
            {
                using (SHA256 sha = SHA256.Create())
                {
                    string hash = BitConverter.ToString(sha.ComputeHash(f)).Replace("-", "").ToLowerInvariant();
                    if (f.Length != r.Size || hash != r.Sha256) throw new InvalidDataException("Wrong file");
                }
                return f;
            }
            catch
            {
                f.Dispose();
                throw;
            }
        }

        /// <summary>Removes the installer of the last update.</summary>
        public void Clean()
        {
            try { if (Directory.Exists(_folder)) Directory.Delete(_folder, true); } catch { }
        }

        /// <summary>The content and its size (-1 if unknown).</summary>
        private async Task<Tuple<Stream, long>> OpenAsync(string url, string file, CancellationToken cancel)
        {
            if (_source != null)
            {
                var f = new FileStream(Path.Combine(_source, file), FileMode.Open, FileAccess.Read, FileShare.Read);
                return Tuple.Create((Stream)f, f.Length);
            }
            HttpResponseMessage res = await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cancel);
            res.EnsureSuccessStatusCode();
            return Tuple.Create(await res.Content.ReadAsStreamAsync(cancel), res.Content.Headers.ContentLength ?? -1);
        }
    }
}
