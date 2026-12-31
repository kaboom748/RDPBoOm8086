# Build RDPBoOm8086 on Windows 11

**DOS driver 1.90F Full or COM · RDPCON 1.40 · [GitHub revision ea56d74](https://github.com/kaboom748/RDPBoOm8086/tree/ea56d74edeeafbc764f369ec6ed0929d434c3adf/RDPBoOm8086-1.90F-Lab)**

Start with a standard Windows 11 PC and two ZIP files. You will assemble the 8086 source and finish with **`RDPBOOM.SYS`** and **`RDPCON.EXE`** in one folder, ready to copy to a DOS PC.

Windows supplies PowerShell and `tar.exe`. The project supplies the assembler and linker. A portable copy of Node.js runs the build scripts. You can use a standard user account and leave your system settings unchanged. You can skip Git, Visual Studio, npm packages, a DOS emulator and signing keys.

## 1. Download two ZIP files

1. Press **Win + E**. In your own Documents folder, create a new, empty folder named **RDPBuild**.
2. Open **Settings > System > About** and check **System type**. On an Intel or AMD PC, choose **x64**. For an ARM-based processor, choose **Arm64**.
3. Download the [RDPBoOm8086 source ZIP](https://github.com/kaboom748/RDPBoOm8086/archive/ea56d74edeeafbc764f369ec6ed0929d434c3adf.zip) and **one** Node.js ZIP below. In File Explorer, move both downloads into **RDPBuild**. Keep their original names and leave them compressed.

| Windows PC | Portable Node.js 24.24.0 |
| --- | --- |
| Intel or AMD | [node-v24.24.0-win-x64.zip](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip) |
| Arm64 | [node-v24.24.0-win-arm64.zip](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-arm64.zip) |

The source link selects an exact commit. GitHub's **Code > Download ZIP** can point to a newer version with a different folder name. If a link opens a preview, use the browser's download button.

## 2. Open Windows PowerShell in RDPBuild

In File Explorer, open **RDPBuild**. Press **Alt + D**, type `powershell.exe -NoProfile` in the address bar and press **Enter**. Keep this window open for the whole build. Copy **one command at a time**, press **Enter** and wait for the `PS` prompt to return. Lines that assign a variable often produce no output. Stop if you see an error.

**Command 01**  List the two ZIP files.

```powershell
Get-ChildItem -File -Filter *.zip | Select-Object -ExpandProperty Name
```

You should see your Node.js ZIP and `RDPBoOm8086-ea56d74edeeafbc764f369ec6ed0929d434c3adf.zip`. If a name ends in `(1).zip`, correct it before continuing.

## 3. Check the Node.js download

On Arm64, change `'x64'` to `'arm64'` in command 03. Leave the other commands unchanged.

**Command 02**  Remember your working folder.

```powershell
$work = (Get-Location).Path
```

**Command 03**  Select x64 or change the value to `arm64`.

```powershell
$arch = 'x64'
```

**Command 04**  Set the name of the Node.js download.

```powershell
$runtime = "node-v24.24.0-win-$arch"
```

**Command 05**  Select the exact GitHub revision.

```powershell
$rev = 'ea56d74edeeafbc764f369ec6ed0929d434c3adf'
```

**Command 06**  Set the project folder name.

```powershell
$repo = "RDPBoOm8086-$rev"
```

**Command 07**  Calculate the SHA-256 hash of the Node.js ZIP.

```powershell
(Get-FileHash -LiteralPath "$runtime.zip" -Algorithm SHA256).Hash
```

Compare the full result with the [official Node.js checksums](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt). Uppercase and lowercase are equivalent. If the value differs, stop and download the correct ZIP again.

| ZIP | Expected SHA-256 |
| --- | --- |
| x64 | `97CDE0E6F2BFC44422CDB37EA507CA06F257B8BD70852EE532D44684E46561FC` |
| Arm64 | `E182BD1026A6811C5EF22D8380DCC0BBB78006F752EE911F830F9B418E0DA22F` |

## 4. Extract Node.js and the project

Extract just the runtime. The `&` tells PowerShell to run the executable whose path is stored in `$node`.

**Command 08**  Extract `node.exe` from the Node.js ZIP.

```powershell
tar.exe -xf "$runtime.zip" "$runtime/node.exe"
```

**Command 09**  Store its full path so it works from any folder.

```powershell
$node = (Resolve-Path -LiteralPath "$runtime\node.exe").Path
```

**Command 10**  Print the Node.js version.

```powershell
& $node --version
```

You should see **`v24.24.0`**. Now extract the project and enter its **Source** folder.

**Command 11**  Extract the GitHub archive.

```powershell
tar.exe -xf "$repo.zip"
```

**Command 12**  Enter the `Source` folder.

```powershell
Set-Location -LiteralPath "$repo\RDPBoOm8086-1.90F-Lab\Source"
```

**Command 13**  Check that the two build scripts exist.

```powershell
Get-Item .\SOURCES\build-view181.js, .\SOURCES\build-rdpcon140.js
```

Check that both script names appear. From here on, run all commands in this same window, inside **Source**. The remaining steps work offline.

## 5. Compile the driver and the companion

**Command 14**  Assemble the Full and COM drivers.

```powershell
& $node .\SOURCES\build-view181.js
```

Look for `Full 1.90F candidate` and `COM 1.90F candidate`. The script name retains the historical number 181. Its output identifies version 1.90F.

**Command 15**  Build RDPCON 1.40.

```powershell
& $node .\SOURCES\build-rdpcon140.js
```

Expect `RDPCON 1.40 offline candidate: 26272 bytes.` Use the generated files below. The `Source\DOS` directory contains older binaries.

| Generated file relative to Source | Bytes | Purpose |
| --- | ---: | --- |
| `VIEW190\FULL\RDPBOOM.SYS` | 29,128 | Ethernet, serial and automatic switching |
| `VIEW190\COM\RDPBOOM.SYS` | 21,178 | Serial only, with a smaller memory footprint |
| `SOURCES\dist\RDPCON140.EXE` | 26,272 | Companion for either driver |

## 6. Collect the two DOS files

Leave `'FULL'` selected for Ethernet or automatic switching. For a dedicated serial connection, change it to `'COM'`. Both drivers use the same DOS filename, so choose one per folder.

**Command 16**  Choose your driver edition.

```powershell
$edition = 'FULL'
```

**Command 17**  Set the destination path.

```powershell
$out = Join-Path $work "DOS-$edition"
```

**Command 18**  Create the output folder. If it already exists, stop and move the old folder before proceeding.

```powershell
New-Item -ItemType Directory -Path $out -ErrorAction Stop
```

**Command 19**  Copy the selected driver.

```powershell
Copy-Item -LiteralPath ".\VIEW190\$edition\RDPBOOM.SYS" -Destination $out
```

**Command 20**  Copy the companion under its DOS filename.

```powershell
Copy-Item -LiteralPath '.\SOURCES\dist\RDPCON140.EXE' -Destination "$out\RDPCON.EXE"
```

**Command 21**  Check both filenames and sizes.

```powershell
Get-ChildItem -LiteralPath $out -File | Format-Table Name, Length -AutoSize
```

This creates **RDPBuild\DOS-FULL** or **RDPBuild\DOS-COM**. The copy step renames the companion to **RDPCON.EXE**. Check for exactly two files with the sizes above. For a second build, use a fresh output folder to protect previous copies.

## 7. Verify the finished files

Run each command separately and compare its result with the table below.

**Command 22**  Check the driver.

```powershell
(Get-FileHash -LiteralPath "$out\RDPBOOM.SYS" -Algorithm SHA256).Hash
```

**Command 23**  Check the companion.

```powershell
(Get-FileHash -LiteralPath "$out\RDPCON.EXE" -Algorithm SHA256).Hash
```

Compare each line with the matching entry for the unmodified [1.90F release](https://github.com/kaboom748/RDPBoOm8086/tree/ea56d74edeeafbc764f369ec6ed0929d434c3adf/RDPBoOm8086-1.90F-Lab). A match confirms that you reproduced the published file byte for byte.

| File | Expected SHA-256 |
| --- | --- |
| Full SYS | `E0E7A828AEDA105795AF446008838E78133C85E60D42079BDED0892815D22838` |
| COM SYS | `FB8B829D5D82CE93DAD84CDE0DDE1BDF05DD82779E167BF9B4A4437293DE9A4B` |
| EXE | `84C8902639386531D89D75C1BDA0DA9C8BBB767B21A1D1A4E4473C8C313D2827` |

If both hashes match, open the output folder in Explorer.

**Command 24**  Open the finished folder in File Explorer.

```powershell
Invoke-Item -LiteralPath $out
```

**You are done.** Copy the pair to the DOS machine using your normal file transfer method. The driver loads under DOS and the companion runs there. Windows 11 is the build host. The `/MAJ` updater accepts separately signed update packages. Keep the raw SYS and EXE for manual installation.

## 8. Optional offline tests

To run the project's full offline build checks and simulations, stay in **Source** and run the following command.

**Command 25**  Run the offline test suite.

```powershell
& $node .\SOURCES\verify190.js
```

Wait for **`64/64 offline checks passed.`** You can run these tests without connecting a DOS computer, network cable or serial device. If any test fails, record the first `FAIL` line and the error underneath it.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| A ZIP file cannot be found | Run step 2 again in the folder containing both ZIP files. Check for duplicate suffixes and confirm the architecture in step 3. |
| `$node` is empty or the window was closed | Open PowerShell in RDPBuild again. Repeat step 3, then use the recovery commands below to reuse your extracted files. |
| `Cannot find module` | Check that your prompt ends in `\RDPBoOm8086-1.90F-Lab\Source>`. Verify that both scripts from step 4 are present. |
| `An item with the specified name ... already exists` | Move the previous DOS-FULL or DOS-COM folder to a safe location before repeating step 6. |
| Wrong size or SHA-256 | Check the driver edition, build messages and revision. Repeat in a fresh folder with the pinned ZIP. Changes to the source can change the hashes. |

**Recover after closing PowerShell.** After repeating step 3, run the next two commands if both ZIP files were already extracted. Resume at step 5.

**Recovery 1**  Restore the path to Node.js.

```powershell
$node = (Resolve-Path -LiteralPath "$runtime\node.exe").Path
```

**Recovery 2**  Return to the source folder.

```powershell
Set-Location -LiteralPath "$repo\RDPBoOm8086-1.90F-Lab\Source"
```

## Build reference

The x64 procedure was tested on Windows 11 with Windows PowerShell 5.1 and portable Node.js 24.24.0. The Arm64 download is provided for convenience and was not tested on Arm hardware.

[Project on GitHub](https://github.com/kaboom748/RDPBoOm8086) · [Node.js 24.24.0 downloads](https://nodejs.org/en/download/archive/v24.24.0) · [Windows tar](https://learn.microsoft.com/en-us/windows/tar/) · [PowerShell Get-FileHash](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/get-filehash?view=powershell-5.1)
