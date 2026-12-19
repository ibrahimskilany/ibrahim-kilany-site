/* ReelRelay.exe: starts the bundled Python (no console window) with the ReelRelay desktop app.
   Anything after the exe name (like --background) is passed on. */
#include <windows.h>
#include <wchar.h>

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE prev, LPWSTR args, int show)
{
    wchar_t dir[MAX_PATH], line[4 * MAX_PATH], python[MAX_PATH];
    DWORD n = GetModuleFileNameW(NULL, dir, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return 1;
    wchar_t *slash = wcsrchr(dir, L'\\');
    if (slash) *slash = 0;
    swprintf(python, MAX_PATH, L"%ls\\runtime\\pythonw.exe", dir);
    swprintf(line, 4 * MAX_PATH, L"\"%ls\" -I -m reelrelay.desktop %ls", python, args ? args : L"");

    STARTUPINFOW si = { sizeof si };
    PROCESS_INFORMATION pi;
    if (!CreateProcessW(python, line, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, dir, &si, &pi)) {
        MessageBoxW(NULL, L"ReelRelay could not start its engine (runtime\\pythonw.exe is missing).\n"
                          L"Please reinstall ReelRelay.", L"ReelRelay", MB_ICONERROR);
        return 1;
    }
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return 0;
}
