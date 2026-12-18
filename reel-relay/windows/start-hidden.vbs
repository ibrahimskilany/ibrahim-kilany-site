' Runs ReelRelay without a console window (used for start-with-Windows).
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir & "\.."
sh.Run """" & dir & "\..\.venv\Scripts\reelrelay.exe"" run", 0, False
