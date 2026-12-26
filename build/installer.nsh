!macro customInstall
  ; On some Windows 11 configurations the Chromium GPU sandbox exits with
  ; STATUS_BREAKPOINT. Launch shortcuts with the compatibility flag; the app
  ; still keeps Node integration disabled and context isolation enabled.
  CreateShortCut "$newDesktopLink" "$appExe" "--no-sandbox" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
  ClearErrors
  WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  CreateShortCut "$newStartMenuLink" "$appExe" "--no-sandbox" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
  ClearErrors
  WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
!macroend
