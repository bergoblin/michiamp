; Michiamp - Inno Setup script for the Windows installer (Michiamp-<version>-setup.exe).
; Built by build-release.ps1, which passes:
;   /DAppVersion=<version>   version from src\Michiamp.csproj
;   /DStageDir=<folder>      release folder that contains app\Michiamp.exe
; Per-user install (no administrator rights), same location the script installer uses.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef StageDir
  #error StageDir is required (run build-release.cmd)
#endif

#define AppName "Michiamp"
#define AppExe  "Michiamp.exe"
#define AppUrl  "https://github.com/bergoblin/michiamp"

[Setup]
; Never change AppId: Windows uses it to recognize updates of the same app.
AppId={{6F3B2C8E-4A1D-4E7B-9C55-2B8D1A7E9F31}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Bergoblin
AppPublisherURL={#AppUrl}
AppSupportURL={#AppUrl}/issues
AppUpdatesURL={#AppUrl}/releases
DefaultDirName={localappdata}\Programs\{#AppName}
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
; GPL-3.0 does not require accepting it to use the program: the first page has a summary, and the license is installed with the app
SetupIconFile=..\src\Assets\app.ico
; Pictures of the wizard, one per screen scale
WizardImageFile=wizard-164.bmp,wizard-328.bmp
WizardSmallImageFile=wizard-small-55.bmp,wizard-small-83.bmp,wizard-small-110.bmp,wizard-small-138.bmp
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
OutputBaseFilename={#AppName}-{#AppVersion}-setup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
VersionInfoVersion={#AppVersion}
VersionInfoCompany=Bergoblin
VersionInfoDescription={#AppName} Setup

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
Name: "it"; MessagesFile: "compiler:Languages\Italian.isl"
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "ja"; MessagesFile: "compiler:Languages\Japanese.isl"

[CustomMessages]
en.OverNew=Update Michiamp%nFrom version %1 to %2. Your data is kept.
en.OverSame=Reinstall Michiamp%nVersion %1 is already installed. Your data is kept.
en.OverOld=Go back to an earlier version%nYou have %1 and it will be replaced with %2. Your data is kept.
es.OverNew=Actualizar Michiamp%nDe la versión %1 a la %2. Tus datos se conservan.
es.OverSame=Reinstalar Michiamp%nLa versión %1 ya está instalada. Tus datos se conservan.
es.OverOld=Volver a una versión anterior%nTienes la %1 y se reemplazará por la %2. Tus datos se conservan.
pt.OverNew=Atualizar o Michiamp%nDa versão %1 para a %2. Seus dados são mantidos.
pt.OverSame=Reinstalar o Michiamp%nA versão %1 já está instalada. Seus dados são mantidos.
pt.OverOld=Voltar a uma versão anterior%nVocê tem a %1 e ela será substituída pela %2. Seus dados são mantidos.
fr.OverNew=Mettre à jour Michiamp%nDe la version %1 à la %2. Vos données sont conservées.
fr.OverSame=Réinstaller Michiamp%nLa version %1 est déjà installée. Vos données sont conservées.
fr.OverOld=Revenir à une version antérieure%nVous avez la %1, qui sera remplacée par la %2. Vos données sont conservées.
de.OverNew=Michiamp aktualisieren%nVon Version %1 auf %2. Deine Daten bleiben erhalten.
de.OverSame=Michiamp neu installieren%nVersion %1 ist bereits installiert. Deine Daten bleiben erhalten.
de.OverOld=Zu einer älteren Version wechseln%nVersion %1 wird durch %2 ersetzt. Deine Daten bleiben erhalten.
it.OverNew=Aggiorna Michiamp%nDalla versione %1 alla %2. I tuoi dati vengono conservati.
it.OverSame=Reinstalla Michiamp%nLa versione %1 è già installata. I tuoi dati vengono conservati.
it.OverOld=Torna a una versione precedente%nHai la %1 e verrà sostituita dalla %2. I tuoi dati vengono conservati.
ru.OverNew=Обновление Michiamp%nС версии %1 до %2. Ваши данные сохранятся.
ru.OverSame=Переустановка Michiamp%nВерсия %1 уже установлена. Ваши данные сохранятся.
ru.OverOld=Возврат к более старой версии%nВерсия %1 будет заменена на %2. Ваши данные сохранятся.
ja.OverNew=Michiamp を更新%nバージョン %1 から %2 へ。データは残ります。
ja.OverSame=Michiamp を再インストール%nバージョン %1 はすでにインストールされています。データは残ります。
ja.OverOld=以前のバージョンに戻す%n%1 を %2 に置き換えます。データは残ります。
en.InfoTitle=Before you start
en.InfoSub=The basics about Michiamp.
en.Info1=Free and open source
en.Info1Note=GPL-3.0 license, included with the app.
en.Info2=Independent app
en.Info2Note=It is not official or affiliated with Google or YouTube.
en.Info3=Your data stays on your PC
en.Info3Note=Michiamp does not collect information.
en.Info4=Signing in is optional
en.Info4Note=It is done on Google's own page. Michiamp does not see your password.
es.InfoTitle=Antes de empezar
es.InfoSub=Lo básico sobre Michiamp.
es.Info1=Gratis y de código abierto
es.Info1Note=Licencia GPL-3.0, incluida con la app.
es.Info2=App independiente
es.Info2Note=No es oficial ni está afiliada a Google o YouTube.
es.Info3=Tus datos se quedan en tu PC
es.Info3Note=Michiamp no recopila información.
es.Info4=Inicio de sesión opcional
es.Info4Note=Se hace en la página de Google. Michiamp no ve tu contraseña.
pt.InfoTitle=Antes de começar
pt.InfoSub=O básico sobre o Michiamp.
pt.Info1=Grátis e de código aberto
pt.Info1Note=Licença GPL-3.0, incluída no app.
pt.Info2=App independente
pt.Info2Note=Não é oficial nem afiliado ao Google ou ao YouTube.
pt.Info3=Seus dados ficam no seu PC
pt.Info3Note=O Michiamp não coleta informações.
pt.Info4=Login opcional
pt.Info4Note=É feito na página do Google. O Michiamp não vê sua senha.
fr.InfoTitle=Avant de commencer
fr.InfoSub=L'essentiel sur Michiamp.
fr.Info1=Gratuit et open source
fr.Info1Note=Licence GPL-3.0, incluse avec l'application.
fr.Info2=Application indépendante
fr.Info2Note=Elle n'est ni officielle ni affiliée à Google ou YouTube.
fr.Info3=Vos données restent sur votre PC
fr.Info3Note=Michiamp ne collecte aucune information.
fr.Info4=Connexion facultative
fr.Info4Note=Elle se fait sur la page de Google. Michiamp ne voit pas votre mot de passe.
de.InfoTitle=Bevor es losgeht
de.InfoSub=Das Wichtigste über Michiamp.
de.Info1=Kostenlos und Open Source
de.Info1Note=GPL-3.0-Lizenz, mit der App geliefert.
de.Info2=Unabhängige App
de.Info2Note=Nicht offiziell und nicht mit Google oder YouTube verbunden.
de.Info3=Deine Daten bleiben auf deinem PC
de.Info3Note=Michiamp sammelt keine Informationen.
de.Info4=Anmeldung optional
de.Info4Note=Sie erfolgt auf der Seite von Google. Michiamp sieht dein Passwort nicht.
it.InfoTitle=Prima di iniziare
it.InfoSub=L'essenziale su Michiamp.
it.Info1=Gratis e open source
it.Info1Note=Licenza GPL-3.0, inclusa nell'app.
it.Info2=App indipendente
it.Info2Note=Non è ufficiale né affiliata a Google o YouTube.
it.Info3=I tuoi dati restano sul tuo PC
it.Info3Note=Michiamp non raccoglie informazioni.
it.Info4=Accesso facoltativo
it.Info4Note=Avviene sulla pagina di Google. Michiamp non vede la tua password.
ru.InfoTitle=Перед началом
ru.InfoSub=Главное о Michiamp.
ru.Info1=Бесплатно и с открытым кодом
ru.Info1Note=Лицензия GPL-3.0, входит в комплект.
ru.Info2=Независимое приложение
ru.Info2Note=Не является официальным и не связано с Google или YouTube.
ru.Info3=Ваши данные остаются на вашем ПК
ru.Info3Note=Michiamp не собирает информацию.
ru.Info4=Вход необязателен
ru.Info4Note=Он выполняется на странице Google. Michiamp не видит ваш пароль.
ja.InfoTitle=始める前に
ja.InfoSub=Michiamp の基本情報です。
ja.Info1=無料でオープンソース
ja.Info1Note=GPL-3.0 ライセンス（アプリに同梱）。
ja.Info2=独立したアプリ
ja.Info2Note=公式アプリではなく、Google や YouTube とは提携していません。
ja.Info3=データはこの PC に残ります
ja.Info3Note=Michiamp は情報を収集しません。
ja.Info4=ログインは任意
ja.Info4Note=Google のページで行います。Michiamp はパスワードを見ません。
en.UsedBefore=You have used Michiamp on this PC before:
en.KeepData=Keep the app's data: it opens as you left it
en.CleanInstall=Clean install: the app opens like the first time
en.CleanLists=(also removes the local lists on this PC)
en.UnSub=Removes the app and only the data you choose.
en.UnChoose=Choose what to remove:
en.UnApp=The program, its shortcuts and starting with Windows.
en.UnAll=All the app's data
en.UnLogin=Sign-in and temporary files
en.UnSettings=Settings, equalizers and themes
en.UnLists=Local lists
en.UnListsNote=The ones saved only on this PC.
en.UnButton=&Uninstall
es.UsedBefore=Ya usaste Michiamp en esta PC:
es.KeepData=Conservar los datos de la app: se abre como la dejaste
es.CleanInstall=Instalación limpia: la app se abre como la primera vez
es.CleanLists=(incluye quitar las listas locales de esta PC)
es.UnSub=Se quita la app y solo los datos que elijas.
es.UnChoose=Elige qué quieres quitar:
es.UnApp=El programa, los accesos directos y el inicio con Windows.
es.UnAll=Todos los datos de la app
es.UnLogin=Inicio de sesión y archivos temporales
es.UnSettings=Configuración, ecualizadores y temas
es.UnLists=Listas locales
es.UnListsNote=Las guardadas solo en esta PC.
es.UnButton=&Desinstalar
pt.UsedBefore=Você já usou o Michiamp neste PC:
pt.KeepData=Manter os dados do app: ele abre como você deixou
pt.CleanInstall=Instalação limpa: o app abre como na primeira vez
pt.CleanLists=(também remove as listas locais deste PC)
pt.UnSub=Remove o app e só os dados que você escolher.
pt.UnChoose=Escolha o que remover:
pt.UnApp=O programa, os atalhos e a inicialização com o Windows.
pt.UnAll=Todos os dados do app
pt.UnLogin=Login e arquivos temporários
pt.UnSettings=Configurações, equalizadores e temas
pt.UnLists=Listas locais
pt.UnListsNote=As salvas só neste PC.
pt.UnButton=&Desinstalar
fr.UsedBefore=Vous avez déjà utilisé Michiamp sur ce PC :
fr.KeepData=Conserver les données de l'application : elle s'ouvre comme vous l'avez laissée
fr.CleanInstall=Installation propre : l'application s'ouvre comme la première fois
fr.CleanLists=(supprime aussi les listes locales de ce PC)
fr.UnSub=Supprime l'application et seulement les données que vous choisissez.
fr.UnChoose=Choisissez ce que vous voulez supprimer :
fr.UnApp=Le programme, ses raccourcis et le démarrage avec Windows.
fr.UnAll=Toutes les données de l'application
fr.UnLogin=Connexion et fichiers temporaires
fr.UnSettings=Paramètres, égaliseurs et thèmes
fr.UnLists=Listes locales
fr.UnListsNote=Celles enregistrées seulement sur ce PC.
fr.UnButton=&Désinstaller
de.UsedBefore=Du hast Michiamp auf diesem PC schon benutzt:
de.KeepData=App-Daten behalten: Die App öffnet sich, wie du sie verlassen hast
de.CleanInstall=Saubere Installation: Die App öffnet sich wie beim ersten Mal
de.CleanLists=(entfernt auch die lokalen Listen auf diesem PC)
de.UnSub=Entfernt die App und nur die Daten, die du auswählst.
de.UnChoose=Wähle, was entfernt werden soll:
de.UnApp=Das Programm, die Verknüpfungen und der Start mit Windows.
de.UnAll=Alle App-Daten
de.UnLogin=Anmeldung und temporäre Dateien
de.UnSettings=Einstellungen, Equalizer und Designs
de.UnLists=Lokale Listen
de.UnListsNote=Nur auf diesem PC gespeicherte Listen.
de.UnButton=&Deinstallieren
it.UsedBefore=Hai già usato Michiamp su questo PC:
it.KeepData=Conserva i dati dell'app: si apre come l'hai lasciata
it.CleanInstall=Installazione pulita: l'app si apre come la prima volta
it.CleanLists=(rimuove anche le liste locali di questo PC)
it.UnSub=Rimuove l'app e solo i dati che scegli.
it.UnChoose=Scegli cosa rimuovere:
it.UnApp=Il programma, i collegamenti e l'avvio con Windows.
it.UnAll=Tutti i dati dell'app
it.UnLogin=Accesso e file temporanei
it.UnSettings=Impostazioni, equalizzatori e temi
it.UnLists=Liste locali
it.UnListsNote=Quelle salvate solo su questo PC.
it.UnButton=&Disinstalla
ru.UsedBefore=Вы уже пользовались Michiamp на этом ПК:
ru.KeepData=Сохранить данные приложения: оно откроется таким, каким вы его оставили
ru.CleanInstall=Чистая установка: приложение откроется как в первый раз
ru.CleanLists=(также удаляет локальные списки на этом ПК)
ru.UnSub=Удаляется приложение и только те данные, которые вы выберете.
ru.UnChoose=Выберите, что удалить:
ru.UnApp=Программа, ярлыки и запуск вместе с Windows.
ru.UnAll=Все данные приложения
ru.UnLogin=Вход и временные файлы
ru.UnSettings=Настройки, эквалайзеры и темы
ru.UnLists=Локальные списки
ru.UnListsNote=Сохранённые только на этом ПК.
ru.UnButton=&Удалить
ja.UsedBefore=この PC では以前 Michiamp を使用しています:
ja.KeepData=アプリのデータを残す: 前回の状態で開きます
ja.CleanInstall=クリーンインストール: 初めてのときと同じ状態で開きます
ja.CleanLists=(この PC のローカルリストも削除します)
ja.UnSub=アプリと、選んだデータだけを削除します。
ja.UnChoose=削除するものを選んでください:
ja.UnApp=プログラム、ショートカット、Windows 起動時の自動実行。
ja.UnAll=アプリのすべてのデータ
ja.UnLogin=ログイン情報と一時ファイル
ja.UnSettings=設定、イコライザー、テーマ
ja.UnLists=ローカルリスト
ja.UnListsNote=この PC だけに保存されたリスト。
ja.UnButton=アンインストール(&U)

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
; Only when an earlier uninstall kept the data (or the portable version was used), never when updating
Name: "keepdata"; Description: "{cm:KeepData}"; GroupDescription: "{cm:UsedBefore}"; Flags: exclusive; Check: HasOldData
Name: "cleaninstall"; Description: "{code:CleanInstallText}"; GroupDescription: "{cm:UsedBefore}"; Flags: exclusive unchecked; Check: HasOldData

[InstallDelete]
; Start clean so files from an older version never mix with the new ones (user data lives elsewhere)
Type: filesandordirs; Name: "{app}\*"

[Files]
Source: "{#StageDir}\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "..\THIRD-PARTY-NOTICES.md"; DestDir: "{app}"; DestName: "THIRD-PARTY-NOTICES.txt"; Flags: ignoreversion
; Picture of the uninstall window
Source: "wizard-small-138.bmp"; DestDir: "{app}"; DestName: "uninstall.bmp"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{userdesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Registry]
; "Start with Windows" is set by the app itself, and Windows notes there if it was turned off in Task Manager.
; Both are removed when the app is uninstalled. Michiamp writes nothing else in the registry and has no services.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "{#AppName}"; ValueType: none; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"; ValueName: "{#AppName}"; ValueType: none; Flags: uninsdeletevalue dontcreatekey

[Run]
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent
; Update started by the app itself: open the new version on the same song
Filename: "{app}\{#AppExe}"; Parameters: "{code:UpdateOptions}"; Flags: nowait; Check: FromApp

[UninstallRun]
; Close Michiamp if it is running in the tray before removing its files (/T: with the web views it opened)
Filename: "{cmd}"; Parameters: "/C taskkill /IM {#AppExe} /T /F"; Flags: runhidden; RunOnceId: "CloseMichiamp"

[Code]
const
  UninstallKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\';
  InnoKey = '{6F3B2C8E-4A1D-4E7B-9C55-2B8D1A7E9F31}_is1';   // AppId

var
  Installed: Boolean;                                       // the app is already installed: this is an update
  OldData: Boolean;                                         // data without the app installed
  UpdateDone: Boolean;
  InfoPage: TWizardPage;
  Asked, DropLogin, DropSettings, DropLists: Boolean;       // choices of the uninstall window
  Changing: Boolean;
  AllBox, LoginBox, SettingsBox, ListsBox: TNewCheckBox;

function RoamingFolder: String;
begin
  Result := ExpandConstant('{userappdata}\{#AppName}');
end;

function LocalFolder: String;
begin
  Result := ExpandConstant('{localappdata}\{#AppName}');
end;

// ---- Deleting data

// The web views may need a few seconds to let go of their files after they close
procedure DeleteFolder(const Folder: String);
var
  I: Integer;
begin
  for I := 1 to 20 do
  begin
    if not DirExists(Folder) then Exit;
    if DelTree(Folder, True, True, True) then Exit;
    Sleep(500);
  end;
end;

// Everything inside a folder except one item
procedure DeleteOthers(const Folder, Keep: String);
var
  Rec: TFindRec;
begin
  if FindFirst(Folder + '\*', Rec) then
  try
    repeat
      if (Rec.Name <> '.') and (Rec.Name <> '..') and (CompareText(Rec.Name, Keep) <> 0) then
      begin
        if Rec.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0 then
          DeleteFolder(Folder + '\' + Rec.Name)
        else
          DeleteFile(Folder + '\' + Rec.Name);
      end;
    until not FindNext(Rec);
  finally
    FindClose(Rec);
  end;
end;

procedure DeleteData(const Login, Prefs, Lists: Boolean);
var
  Web, Profile: String;
begin
  Web := LocalFolder + '\WebView2\EBWebView';
  Profile := Web + '\Default';
  if Login and Prefs and Lists then
  begin
    DeleteFolder(LocalFolder);
    DeleteFolder(RoamingFolder);
    DeleteFile(ExpandConstant('{userdesktop}\{#AppName}-diagnostics.txt'));
    Exit;
  end;
  // The equalizers are in "Local Storage", inside the same folder as the sign-in
  if Login and Prefs then
    DeleteFolder(LocalFolder)
  else if Login then
  begin
    DeleteOthers(Web, 'Default');
    DeleteOthers(Profile, 'Local Storage');
  end
  else if Prefs then
    DeleteFolder(Profile + '\Local Storage');
  if Prefs then
  begin
    DeleteFile(RoamingFolder + '\settings.ini');
    DeleteFile(RoamingFolder + '\last.json');
    DeleteFolder(RoamingFolder + '\themes');
  end;
  if Lists then
  begin
    DeleteFile(RoamingFolder + '\playlists.json');
    DeleteFile(RoamingFolder + '\playlists.json.bak');
    DeleteFile(RoamingFolder + '\playlists.damaged.json');
  end;
  RemoveDir(RoamingFolder);   // only if it is empty
end;

// ---- Install

// The app starts the update with /UPDATE=1, and /PLAY=1 if the music was playing
function FromApp: Boolean;
begin
  Result := ExpandConstant('{param:UPDATE|0}') = '1';
end;

function UpdateOptions(Param: String): String;
begin
  Result := '--updated';
  if ExpandConstant('{param:PLAY|0}') = '1' then
    Result := Result + ' --play';
end;

function InitializeSetup: Boolean;
var
  I: Integer;
begin
  // The app is closing: it saves the song and lets go of its files
  if FromApp then
    for I := 1 to 60 do
    begin
      if not CheckForMutexes('Local\Michiamp.SingleInstance') then Break;
      Sleep(250);
    end;
  Installed := RegKeyExists(HKCU, UninstallKey + InnoKey) or RegKeyExists(HKCU, UninstallKey + '{#AppName}');
  OldData := not Installed and
    (FileExists(RoamingFolder + '\settings.ini') or DirExists(LocalFolder + '\WebView2'));
  Result := True;
end;

function HasOldData: Boolean;
begin
  Result := OldData;
end;

// Local lists are only on this PC and cannot be recovered, so the option says it when there are some
function CleanInstallText(Param: String): String;
var
  Json: AnsiString;
begin
  Result := CustomMessage('CleanInstall');
  if LoadStringFromFile(RoamingFolder + '\playlists.json', Json) then
    if Length(Trim(String(Json))) > 2 then   // more than []
      Result := Result + ' ' + CustomMessage('CleanLists');
end;

// First page: what Michiamp is, in four points
function AddInfo(const Text: String; const Top, Height: Integer; const Heading: Boolean): Integer;
var
  Line: TNewStaticText;
begin
  Line := TNewStaticText.Create(InfoPage);
  Line.Parent := InfoPage.Surface;
  Line.AutoSize := False;
  Line.WordWrap := True;
  Line.SetBounds(0, ScaleY(Top), InfoPage.SurfaceWidth, ScaleY(Height));
  Line.Caption := Text;
  if Heading then
    Line.Font.Style := [fsBold]
  else
    Line.Font.Color := clGrayText;
  Result := Top + Height;
end;

procedure InitializeWizard;
var
  Y: Integer;
begin
  InfoPage := CreateCustomPage(wpWelcome, CustomMessage('InfoTitle'), CustomMessage('InfoSub'));
  Y := AddInfo(CustomMessage('Info1'), 0, 17, True);
  Y := AddInfo(CustomMessage('Info1Note'), Y, 34, False);
  Y := AddInfo(CustomMessage('Info2'), Y, 17, True);
  Y := AddInfo(CustomMessage('Info2Note'), Y, 34, False);
  Y := AddInfo(CustomMessage('Info3'), Y, 17, True);
  Y := AddInfo(CustomMessage('Info3Note'), Y, 34, False);
  Y := AddInfo(CustomMessage('Info4'), Y, 17, True);
  AddInfo(CustomMessage('Info4Note'), Y, 34, False);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = InfoPage.ID) and Installed;   // not when updating
end;

// Last page before installing: says it when Michiamp is already installed
function OverText: String;
var
  Old: String;
  OldPacked, NewPacked: Int64;
  Order: Integer;
begin
  Result := '';
  if not Installed then Exit;
  if not RegQueryStringValue(HKCU, UninstallKey + InnoKey, 'DisplayVersion', Old) then
    if not RegQueryStringValue(HKCU, UninstallKey + '{#AppName}', 'DisplayVersion', Old) then Exit;
  if not StrToVersion(Old, OldPacked) or not StrToVersion('{#AppVersion}', NewPacked) then Exit;
  Order := ComparePackedVersion(OldPacked, NewPacked);
  if Order < 0 then
    Result := CustomMessage('OverNew')
  else if Order = 0 then
    Result := CustomMessage('OverSame')
  else
    Result := CustomMessage('OverOld');
  Result := FmtMessage(Result, [Old, '{#AppVersion}']);
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  Result := OverText;
  if (Result <> '') and (MemoTasksInfo <> '') then
    Result := Result + NewLine + NewLine;
  Result := Result + MemoTasksInfo;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
  Command: String;
begin
  if (CurStep = ssInstall) and OldData then
    if WizardIsTaskSelected('cleaninstall') then
    begin
      // The portable version could be open
      Exec(ExpandConstant('{cmd}'), '/C taskkill /IM {#AppExe} /T /F', '', SW_HIDE, ewWaitUntilTerminated, Code);
      DeleteData(True, True, True);
    end;
  if CurStep = ssPostInstall then
  begin
    UpdateDone := True;
    // Remove the entry left by the older script-based installer, so "Installed apps" shows Michiamp only once
    RegDeleteKeyIncludingSubkeys(HKCU, UninstallKey + '{#AppName}');
    // From Windows, the uninstaller opens its own window (/ASK) instead of the standard question (/SILENT skips it)
    if RegQueryStringValue(HKCU, UninstallKey + InnoKey, 'UninstallString', Command) then
      if Pos('/ASK', Command) = 0 then
        RegWriteStringValue(HKCU, UninstallKey + InnoKey, 'UninstallString', Command + ' /SILENT /ASK');
  end;
end;

// The app closed to be updated and it could not be done: open the version that was there, which will tell it
procedure DeinitializeSetup;
var
  Code: Integer;
  App: String;
begin
  App := ExpandConstant('{localappdata}\Programs\{#AppName}\{#AppExe}');
  if FromApp and not UpdateDone and FileExists(App) then
    Exec(App, '--update-failed', '', SW_SHOWNORMAL, ewNoWait, Code);
end;

// ---- Uninstall

procedure AllClick(Sender: TObject);
begin
  if Changing then Exit;
  Changing := True;
  LoginBox.Checked := AllBox.Checked;
  SettingsBox.Checked := AllBox.Checked;
  ListsBox.Checked := AllBox.Checked;
  Changing := False;
end;

procedure OneClick(Sender: TObject);
begin
  if Changing then Exit;
  Changing := True;
  AllBox.Checked := LoginBox.Checked and SettingsBox.Checked and ListsBox.Checked;
  Changing := False;
end;

function AddText(Form: TSetupForm; Parent: TWinControl; const Text: String; const X, Y: Integer): TNewStaticText;
begin
  Result := TNewStaticText.Create(Form);
  Result.Parent := Parent;
  Result.Left := ScaleX(X);
  Result.Top := ScaleY(Y);
  Result.Caption := Text;
end;

function AddBox(Form: TSetupForm; const Text: String; const X, Y: Integer): TNewCheckBox;
begin
  Result := TNewCheckBox.Create(Form);
  Result.Parent := Form;
  Result.Left := ScaleX(X);
  Result.Top := ScaleY(Y);
  Result.Width := ScaleX(476 - X);
  Result.Height := ScaleY(19);
  Result.Caption := Text;
end;

function AddButton(Form: TSetupForm; const Text: String; const X, Answer: Integer): TNewButton;
begin
  Result := TNewButton.Create(Form);
  Result.Parent := Form;
  Result.Left := ScaleX(X);
  Result.Top := ScaleY(286);
  Result.Width := ScaleX(100);
  Result.Height := ScaleY(25);
  Result.Caption := Text;
  Result.ModalResult := Answer;
end;

// Window to choose what to remove. Nothing is chosen at first: the data is kept
function AskWhatToRemove: Boolean;
var
  Form: TSetupForm;
  Header: TPanel;
  Title: TNewStaticText;
  Cat: TBitmapImage;
  Box: TNewCheckBox;
  Button: TNewButton;
begin
#if Ver >= EncodeVer(6, 6, 0)
  Form := CreateCustomForm(500, 324, True, True);
#else
  Form := CreateCustomForm;
  Form.ClientWidth := ScaleX(500);
  Form.ClientHeight := ScaleY(324);
#endif
  try
    Form.Caption := FmtMessage(CustomMessage('UninstallProgram'), ['{#AppName}']);
    Form.Position := poScreenCenter;

    Header := TPanel.Create(Form);
    Header.Parent := Form;
    Header.SetBounds(0, 0, Form.ClientWidth, ScaleY(58));
    Header.BevelOuter := bvNone;
    Header.ParentBackground := False;
    Header.Color := clWindow;
    Title := AddText(Form, Header, Form.Caption, 20, 11);
    Title.Font.Style := [fsBold];
    AddText(Form, Header, CustomMessage('UnSub'), 32, 31);
    if FileExists(ExpandConstant('{app}\uninstall.bmp')) then
    begin
      Cat := TBitmapImage.Create(Form);
      Cat.Parent := Header;
      Cat.SetBounds(Form.ClientWidth - ScaleX(56), ScaleY(6), ScaleX(46), ScaleY(46));
      Cat.Stretch := True;
      Cat.Bitmap.LoadFromFile(ExpandConstant('{app}\uninstall.bmp'));
    end;

    AddText(Form, Form, CustomMessage('UnChoose'), 32, 74);
    Box := AddBox(Form, '{#AppName}', 32, 98);
    Box.Checked := True;
    Box.Enabled := False;
    AddText(Form, Form, CustomMessage('UnApp'), 50, 118);
    AllBox := AddBox(Form, CustomMessage('UnAll'), 32, 146);
    LoginBox := AddBox(Form, CustomMessage('UnLogin'), 52, 170);
    SettingsBox := AddBox(Form, CustomMessage('UnSettings'), 52, 194);
    ListsBox := AddBox(Form, CustomMessage('UnLists'), 52, 218);
    AddText(Form, Form, CustomMessage('UnListsNote'), 70, 238);
    AllBox.OnClick := @AllClick;
    LoginBox.OnClick := @OneClick;
    SettingsBox.OnClick := @OneClick;
    ListsBox.OnClick := @OneClick;

    Button := AddButton(Form, CustomMessage('UnButton'), 272, mrOk);
    Button.Default := True;
    Form.ActiveControl := Button;
    Button := AddButton(Form, SetupMessage(msgButtonCancel), 380, mrCancel);
    Button.Cancel := True;

    Result := Form.ShowModal = mrOk;
    if Result then
    begin
      DropLogin := LoginBox.Checked;
      DropSettings := SettingsBox.Checked;
      DropLists := ListsBox.Checked;
    end;
  finally
    Form.Free;
  end;
end;

// A silent uninstall (without /ASK) asks nothing and keeps the data
function InitializeUninstall: Boolean;
begin
  Asked := (Pos('/ASK', Uppercase(GetCmdTail)) > 0) or not UninstallSilent;
  Result := True;
  if Asked then
    Result := AskWhatToRemove;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
  begin
    // Component that .NET unpacks to run the single-file app: never of use again
    DeleteFolder(ExpandConstant('{%TEMP}\.net\{#AppName}'));
    if DropLogin or DropSettings or DropLists then
      DeleteData(DropLogin, DropSettings, DropLists);
  end;
  // /SILENT also skips the final message of the uninstaller
  if (CurUninstallStep = usDone) and Asked and UninstallSilent then
    MsgBox(FmtMessage(SetupMessage(msgUninstalledAll), ['{#AppName}']), mbInformation, MB_OK);
end;
