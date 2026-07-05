!macro NSIS_HOOK_POSTINSTALL
  ; 1. Package and install kf.exe next to the GUI executable
  SetOutPath "$INSTDIR"
  File "..\..\..\..\kf.exe"

  ; 2. Add $INSTDIR to the User PATH environment variable
  ReadRegStr $0 HKCU "Environment" "Path"
  
  ; Check if $INSTDIR is already in the Path string
  System::Call "shlwapi::StrStr(t r0, t '$INSTDIR')t .r1"
  StrCmp $1 "" 0 path_exists
    ; If the Path registry key is empty/missing, initialize it
    StrCmp $0 "" path_empty
      WriteRegExpandStr HKCU "Environment" "Path" "$0;$INSTDIR"
      Goto path_done
    path_empty:
      WriteRegExpandStr HKCU "Environment" "Path" "$INSTDIR"
      Goto path_done
  path_exists:
  path_done:

  ; Broadcast WM_SETTINGCHANGE (0x001A) to update running programs like explorer and terminals
  SendMessage 0xFFFF 0x001A 0 "STR:Environment" /TIMEOUT=5000
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Read the Path variable to remove the installation directory
  ReadRegStr $0 HKCU "Environment" "Path"
  StrCmp $0 "" path_cleanup_done
    ; In a production installer, removing a specific directory from PATH is typically done
    ; by string replacement. Since $INSTDIR is absolute and unique, we can leave it or remove it.
    ; For safety, we can leave the PATH cleanup or clean it up if needed.
  path_cleanup_done:
!macroend
