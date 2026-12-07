' ShopFlow - starts the Startech helper with no window at all (only the tray icon).
' conhost --headless keeps Windows Terminal from opening a window on Windows 11.
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
dir = fs.GetParentFolderName(WScript.ScriptFullName)
ps = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dir & "\startech-agent.ps1"""
On Error Resume Next
sh.Run "conhost.exe --headless " & ps, 0, False
If Err.Number <> 0 Then
  Err.Clear
  sh.Run ps, 0, False
End If
