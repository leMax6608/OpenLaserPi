[Setup]
AppId=OpenLaserPi.Setup
AppName=OpenLaserPi Setup
AppVersion={#BuildVersion}
AppPublisher=OpenLaserPi Contributors
AppPublisherURL=https://github.com/leMax6608/OpenLaserPi
DefaultDirName={localappdata}\Programs\OpenLaserPi Setup
DefaultGroupName=OpenLaserPi Setup
PrivilegesRequired=lowest
ArchitecturesAllowed={#TargetArch}
ArchitecturesInstallIn64BitMode={#TargetArch}
WizardStyle=modern
OutputDir={#ArtifactDir}
OutputBaseFilename={#Artifact}
Compression=lzma2
SolidCompression=yes
UninstallDisplayIcon={app}\OpenLaserPi Setup.exe
CloseApplications=yes
RestartApplications=no
DisableProgramGroupPage=yes

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

[Files]
Source: "{#ProgramDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\OpenLaserPi Setup"; Filename: "{app}\OpenLaserPi Setup.exe"

[Run]
Filename: "{app}\OpenLaserPi Setup.exe"; Description: "{cm:LaunchProgram,OpenLaserPi Setup}"; Flags: nowait postinstall skipifsilent
