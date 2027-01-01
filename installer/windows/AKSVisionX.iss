#define AppName "AKS VisionX"
#ifndef AppVersion
#define AppVersion "1.0.0"
#endif
#define AppPublisher "AKS VisionX"

[Setup]
AppId={{1BF2E3A7-9F4C-4D47-8E0C-AC72B99C771D}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={localappdata}\Programs\AKS VisionX
DisableDirPage=no
UsePreviousAppDir=no
DefaultGroupName=AKS VisionX
OutputDir=build\output
OutputBaseFilename=AKS-VisionX-Setup-{#AppVersion}-x64
UninstallDisplayName={#AppName}
SetupIconFile=..\..\desktop\assets\aks-visionx.ico
WizardImageFile=build\wizard-image.bmp
WizardSmallImageFile=build\wizard-small.bmp
InfoBeforeFile=SystemRequirements.rtf
MinVersion=10.0
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
ExtraDiskSpaceRequired=3145728
PrivilegesRequired=lowest
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
Uninstallable=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"; Flags: unchecked

[Files]
Source: "build\stage\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\AKS VisionX"; Filename: "{app}\desktop\AKS VisionX.exe"; WorkingDir: "{app}\desktop"
Name: "{group}\Uninstall AKS VisionX"; Filename: "{uninstallexe}"
Name: "{autodesktop}\AKS VisionX"; Filename: "{app}\desktop\AKS VisionX.exe"; WorkingDir: "{app}\desktop"; Tasks: desktopicon

[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\tools\setup-windows.ps1"" -AppDir ""{app}"""; StatusMsg: "Updating AI and camera dependencies and preparing AKS VisionX..."; Flags: waituntilterminated; Check: not WizardSilent
Filename: "{app}\desktop\AKS VisionX.exe"; Description: "Start AKS VisionX"; Flags: postinstall nowait skipifsilent; Check: FileExists(ExpandConstant('{app}\.setup-complete')) and FileExists(ExpandConstant('{app}\.venv-ai\Scripts\python.exe'))

[UninstallDelete]
Type: filesandordirs; Name: "{app}\.venv-ai"
Type: filesandordirs; Name: "{app}\backend\staticfiles"
Type: files; Name: "{app}\.setup-complete"
