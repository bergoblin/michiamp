#:property PublishAot=false
// Keys that sign the updates of Michiamp (maintainers only). Use update-keys.cmd and build-release.cmd; they call this:
//   dotnet run tools/update-keys.cs -- menu <src\UpdateKey.cs>
//   dotnet run tools/update-keys.cs -- sign <Michiamp-x.y.z-setup.exe> <version> <src\UpdateKey.cs>
// Michiamp trusts two keys: the usual one, in "Documents\Michiamp update key", and a reserve one that lives only on a USB
// drive, in case the first one or its password is lost. The files are encrypted. Never share them or upload them.
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

string mainFile = Path.Combine(Environment.GetEnvironmentVariable("MICHIAMP_KEY_FOLDER")
    ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Michiamp update key"), "michiamp-update-key.pem");
const string ReserveName = "michiamp-reserve-key.pem";

try
{
    if (args.Length == 2 && args[0] == "menu") return Menu(args[1]);
    if (args.Length == 4 && args[0] == "sign") return Sign(args[1], args[2], args[3]);
    Console.WriteLine("Use update-keys.cmd or build-release.cmd.");
    return 1;
}
catch (Exception ex)
{
    Say(ex.Message, ConsoleColor.Red);
    return 1;
}

int Menu(string source)
{
    string code = File.ReadAllText(source);
    Console.WriteLine("Keys that sign the updates of Michiamp");
    Console.WriteLine();
    Console.WriteLine("  Usual key:   " + (File.Exists(mainFile) ? mainFile : "not on this PC") + (Read(code, "Public") == "" ? "  (not in this project yet)" : ""));
    Console.WriteLine("  Reserve key: " + (Read(code, "Reserve") == "" ? "not in this project yet" : "in this project"));
    Console.WriteLine();
    Console.WriteLine("  1  Create the usual key, or put the one you have in this project");
    Console.WriteLine("  2  Create the reserve key on a USB drive, or put the one you have in this project");
    Console.WriteLine("  3  Change the password of a key");
    Console.WriteLine("  4  Check the password of a key");
    Console.WriteLine();
    switch (Ask("Number (Enter to leave): "))
    {
        case "1": PutKey(mainFile, "Public", source); break;
        case "2": PutKey(Path.Combine(Folder(), ReserveName), "Reserve", source); break;
        case "3": ChangePassword(Which()); break;
        case "4":
            using (ECDsa ec = Open(Which())) Say("The password is right.", ConsoleColor.Green);
            break;
    }
    return 0;
}

// Creates a key (or opens the one that is there) and writes its public part in the project
void PutKey(string file, string name, string source)
{
    string code = File.ReadAllText(source), old = Read(code, name);
    using ECDsa ec = File.Exists(file) ? Open(file) : ECDsa.Create(ECCurve.NamedCurves.nistP256);
    string key = Convert.ToBase64String(ec.ExportSubjectPublicKeyInfo());
    if (old != "" && old != key)
    {
        // With another key, the installed versions reject the updates
        Say("The project already has another key in this place. If a version with it was published, do not change it.", ConsoleColor.Yellow);
        if (Ask("Type CHANGE to replace it: ") != "CHANGE") throw new Exception("Nothing was changed.");
    }
    if (key == Read(code, name == "Public" ? "Reserve" : "Public")) throw new Exception("The two keys must be different.");
    if (!File.Exists(file))
    {
        Save(ec, file, NewPassword());
        Say("Key created: " + file, ConsoleColor.Green);
        Console.WriteLine(name == "Public" ? "Copy that file to a USB drive too." : "Keep that drive in a safe place, and its password somewhere else.");
        Console.WriteLine("Never send the file to anyone or upload it to GitHub.");
    }
    File.WriteAllText(source, Place(name).Replace(code, m => m.Groups[1].Value + key + "\""));
    Say("Its public part is in src\\UpdateKey.cs (that one can be shared).", ConsoleColor.Green);
}

void ChangePassword(string file)
{
    using ECDsa ec = Open(file, "Current password: ");
    string p = NewPassword(), next = file + ".new";
    File.Delete(next);
    Save(ec, next, p);
    using (ECDsa check = ECDsa.Create()) check.ImportFromEncryptedPem(File.ReadAllText(next), p);
    File.Move(next, file, true);
    Say("Password changed: " + file, ConsoleColor.Green);
    Console.WriteLine("The copies of this file in other places keep the old password: replace them.");
}

int Sign(string setup, string version, string source)
{
    string file = mainFile;
    if (!File.Exists(file))
    {
        Say("The usual key is not here: " + file, ConsoleColor.Yellow);
        string moved = Ask("If you moved it, type its folder (Enter to use the reserve key): ").Trim('"');
        if (moved != "") file = Path.Combine(moved, Path.GetFileName(mainFile));
    }
    else Console.WriteLine("Type the password of the usual key to sign the update " + version + " (Enter to use the reserve key).");
    string p = File.Exists(file) ? Password("Password: ") : "";
    if (p == "")
    { file = Path.Combine(Folder(), ReserveName); p = Password("Password of the reserve key: "); }
    using ECDsa ec = OpenWith(file, p);
    string key = Convert.ToBase64String(ec.ExportSubjectPublicKeyInfo()), code = File.ReadAllText(source);
    if (key != Read(code, "Public") && key != Read(code, "Reserve"))
        throw new Exception("This key is not in src\\UpdateKey.cs, so the update would be rejected. Use update-keys.cmd and build again.");
    string hash;
    long size;
    using (var f = File.OpenRead(setup)) { size = f.Length; hash = Convert.ToHexStringLower(SHA256.HashData(f)); }
    string text = $"app=Michiamp\nversion={version}\nfile={Path.GetFileName(setup)}\nsize={size}\nsha256={hash}\n";
    string signature = Convert.ToBase64String(ec.SignData(Encoding.ASCII.GetBytes(text), HashAlgorithmName.SHA256));
    File.WriteAllText(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(setup))!, "Michiamp-update.txt"), signature + "\n" + text);
    Say("Update signed: Michiamp-update.txt", ConsoleColor.Green);
    return 0;
}

// ---- Files

Regex Place(string name) => new Regex("(\\b" + name + " = \")[^\"]*\"");

string Read(string code, string name)
{
    Match m = Place(name).Match(code);
    if (!m.Success) throw new Exception("Cannot find the place of the keys in src\\UpdateKey.cs.");
    return m.Value.Substring(m.Groups[1].Length).TrimEnd('"');
}

ECDsa Open(string file, string label = "Password: ") => OpenWith(file, Password(label));

ECDsa OpenWith(string file, string password)
{
    if (!File.Exists(file)) throw new Exception("There is no key here: " + file);
    ECDsa ec = ECDsa.Create();
    try { ec.ImportFromEncryptedPem(File.ReadAllText(file), password); return ec; }
    catch (CryptographicException) { ec.Dispose(); throw new Exception("Wrong password. Nothing was changed."); }
}

void Save(ECDsa ec, string file, string password)
{
    var how = new PbeParameters(PbeEncryptionAlgorithm.Aes256Cbc, HashAlgorithmName.SHA256, 600000);
    Directory.CreateDirectory(Path.GetDirectoryName(file)!);
    using var f = new StreamWriter(new FileStream(file, FileMode.CreateNew));
    f.Write(ec.ExportEncryptedPkcs8PrivateKeyPem(password, how) + "\n");
}

// ---- Questions

string Which()
{
    while (true)
    {
        string a = Ask("Which key? 1 usual, 2 reserve (Enter to leave): ");
        if (a == "1") return mainFile;
        if (a == "2") return Path.Combine(Folder(), ReserveName);
        if (a == "") throw new Exception("Nothing was changed.");
        Console.WriteLine("Type 1 or 2. The password is asked for afterwards.");
    }
}

string Folder()
{
    string a = Ask("USB drive of the reserve key (for example E:): ").Trim('"');
    if (a.Length == 1) a += ":";
    if (a.EndsWith(':')) a += "\\";
    if (a == "") throw new Exception("Nothing was changed.");
    a = Path.GetFullPath(a);
    if (Directory.Exists(a)) return a;
    if (!Directory.Exists(Path.GetPathRoot(a))) throw new Exception("That drive does not exist. Nothing was changed.");
    if (!Ask("That folder does not exist. Create it? (y/N): ").StartsWith("y", StringComparison.OrdinalIgnoreCase)) throw new Exception("Nothing was changed.");
    return Directory.CreateDirectory(a).FullName;
}

string NewPassword()
{
    Console.WriteLine("Choose a password (12 characters or more). Nobody can recover it: keep it in a safe place.");
    Console.WriteLine("It is not shown while you type.");
    string p = Password("New password: ");
    if (p.Length < 12) throw new Exception("It is too short. Nothing was changed.");
    if (p != Password("Again:        ")) throw new Exception("They are not the same. Nothing was changed.");
    return p;
}

string Ask(string label)
{
    Console.Write(label);
    return (Console.ReadLine() ?? "").Trim();
}

string Password(string label)
{
    Console.Write(label);
    if (Console.IsInputRedirected) return Console.ReadLine() ?? "";
    var s = new StringBuilder();
    while (true)
    {
        ConsoleKeyInfo k = Console.ReadKey(true);
        if (k.Key == ConsoleKey.Enter) { Console.WriteLine(); return s.ToString(); }
        if (k.Key == ConsoleKey.Backspace) { if (s.Length > 0) s.Length--; }
        else if (!char.IsControl(k.KeyChar)) s.Append(k.KeyChar);
    }
}

void Say(string text, ConsoleColor color)
{
    Console.ForegroundColor = color;
    Console.WriteLine(text);
    Console.ResetColor();
}
