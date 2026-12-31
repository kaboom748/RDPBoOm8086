beta version

# RDPBoOm8086

**Use a modern browser as the keyboard, text monitor and mouse for a real DOS PC.** Connect over Ethernet or a null-modem cable. Someone at the DOS machine approves each session with **F10** and can stop it at any time.

<img width="1889" height="905" alt="RDPBoOm8086 connected to a 286 running MS-DOS Editor, with the DOS text screen and PS/2 mouse controls visible in the browser" src="https://github.com/user-attachments/assets/8ebc4488-5a65-45a2-bd51-1fb2b90137aa" />

*MS-DOS Editor on the 286, viewed in the browser. The yellow outline marks the DOS mouse position.*

**Current release** · 1.90F LAB driver · RDPCON 1.40 · Text KVM · 8086 assembly

The best place to start is the **DOS command prompt**. The resident driver stays available when you launch a text application. You can run `DIR`, change directories or open an editor without keeping a remote-control program in the foreground.

| What is on the DOS monitor? | What to expect in the browser |
| --- | --- |
| DOS command prompt | Live text, cursor, colors and remote keyboard. The standard prompt has no mouse-driven interface. |
| A compatible text application | Keyboard and mouse control when the program accepts BIOS keyboard input and polls the DOS mouse driver. |
| Some menus in EDIT, Microsoft Diagnostics (MSD) or a busy program | **Monitoring only may be possible.** The screen can keep updating while remote keys and clicks are refused. |
| A graphics mode or a game using a graphics framebuffer | No live picture or remote control in this release. Return to a supported text mode. |

[Installation](#installation) · [Boot profiles](#boot-profiles) · [First connection](#first-connection) · [Keyboard and mouse](#keyboard-and-mouse) · [Switching links](#switching-links) · [Command reference](#command-reference) · [Troubleshooting](#troubleshooting) · [How it works](#how-it-works)

> [!WARNING]
> Use a trusted, isolated LAN or a private serial cable. The driver key, screen and input travel in clear text. Never forward TCP port 8086 to the Internet. Keep your real `CONFIG.SYS`, its backups and your key out of public repositories and screenshots.

## Installation

**Already copied the SYS and EXE?** [Generate your key](#2-generate-the-driver-key-on-the-modern-pc), then pick the wiring that matches your machine.

| What you have | Which example to follow |
| --- | --- |
| A cable and no Ethernet card | [Serial only](#a-serial-only-no-network-card) |
| An Ethernet card and no free COM port | [Ethernet with DHCP or a fixed address](#b-ethernet-only) |
| Both links | [Ethernet first](#c-both-cables-ethernet-first) or [serial first](#d-both-cables-serial-first) |
| A machine that should stay offline until someone is present | [Start with both links off](#e-start-with-remote-access-off) |

### 1. Put each file on the right PC

Download **Code → Download ZIP** from [the repository](https://github.com/kaboom748/RDPBoOm8086) and extract it. Open [RDPBoOm8086-1.90F-Lab](RDPBoOm8086-1.90F-Lab/). You can use the supplied binaries directly.

| File in the release folder | Destination | When to use it |
| --- | --- | --- |
| [FULL/RDPBOOM.SYS](RDPBoOm8086-1.90F-Lab/FULL/RDPBOOM.SYS) · 29,128 bytes | `C:\RDPBOOM.SYS` | Recommended for Ethernet, both links, or switching between them. |
| [COM/RDPBOOM.SYS](RDPBoOm8086-1.90F-Lab/COM/RDPBOOM.SYS) · 21,178 bytes | `C:\RDPBOOM.SYS` | Smaller serial-only build for a machine with no network card. |
| [RDPCON.EXE](RDPBoOm8086-1.90F-Lab/RDPCON.EXE) · 26,272 bytes | `C:\RDPCON.EXE` | Local diagnostics, network configuration and updates for either driver, subject to available hardware. |
| [RDPBoOm8086-Console190F.html](RDPBoOm8086-1.90F-Lab/RDPBoOm8086-Console190F.html) | Modern PC | Open the downloaded file in desktop Chrome or Edge. The GitHub file preview cannot operate the console. |

**Install one SYS only.** Both editions have the same filename. The files in `Source\DOS` are older build inputs. If you already copied the matching SYS and EXE to `C:\`, continue below.

### 2. Generate the driver key on the modern PC

1. Open the downloaded HTML. Choose **Network & maintenance → Setup → DOS startup and LAN access**.
2. Click **Generate key**. Save the 32 hexadecimal digits privately before switching workspaces. You do not need a cable for this step.
3. Replace **`KEY32`** in the examples below with those 32 digits. Keep `/KEY=` and omit spaces, quotes and separators. The same key works over LAN and serial.
4. Return to **Text KVM**. You will paste only the digits into **Driver key** when you connect.

Use the profile lines below for 1.90F. The maintenance pane also contains older `/WEB` startup examples. The driver key is a connection credential. The separate owner signing key is only used to sign update packages.

### 3. Prepare the DOS startup files

The examples assume the DOS boot drive is `C:`. Keep a bootable recovery disk. Back up each existing file before editing it. Use a different backup name if the one shown already exists. Run each line separately.

```bat
COPY C:\CONFIG.SYS C:\CONFIG.RBK
COPY C:\AUTOEXEC.BAT C:\AUTOEXEC.RBK
```

Use `EDIT C:\CONFIG.SYS` to add or replace **one** `DEVICE=` line from [Boot profiles](#boot-profiles). Use `EDIT C:\AUTOEXEC.BAT` for the hardware drivers below. Preserve your existing DOS, disk, memory and keyboard settings. If EDIT is unavailable, use a plain ASCII editor.

DOS loads `RDPBOOM.SYS` first. It creates the local `RDPINFO` device and stays in memory. The Ethernet and mouse programs can load later in `AUTOEXEC.BAT`. Put them before any application that starts automatically. You can leave `RDPCON.EXE` on disk until you need it. No `/PLAY` wrapper or special `PATH` setting is required.

### 4. Install the Ethernet packet driver for LAN use

Skip this section on a serial-only PC. RDPBoOm needs a **DOS Ethernet II packet driver** for your exact network adapter. The driver supplied with the card or a compatible packet driver provides the interface. A Windows driver or an ODI/NDIS installation alone does not provide it.

1. Identify the adapter, hardware IRQ and I/O address using its documentation or setup utility. Check that they do not conflict with the serial ports. Connect the cable to the same local network as the browser PC.
2. Copy the packet driver into a directory such as `C:\NET`. If a working packet driver is already loaded, reuse it and its interrupt number.
3. Add the appropriate command to `AUTOEXEC.BAT`. For example, a [3Com EtherLink III with `3C5X9PD.COM`](https://www.wdj-consulting.com/blog/ethflop/) can use the following line.

```bat
C:\NET\3C5X9PD.COM 0x60
```

For a compatible NE2000 driver using the [traditional packet driver syntax](https://www.ibiblio.org/pub/micro/pc-stuff/freedos/files/net/mtcp/2025-01-10/mTCP_2025-01-10.pdf#page=16), the next example assumes **hardware IRQ 5** and **I/O address 300h**. Use it only if those values match your card and your driver's instructions. Run only the command for your adapter.

```bat
C:\NET\NE2000.COM 0x60 5 0x300
```

The first argument `0x60` selects a **software interrupt**. It pairs with `/PKT=60` in `CONFIG.SYS`. It is independent of the card's hardware IRQ. If you choose `0x62`, use `/PKT=62`. Check the packet driver's startup message for successful installation and a valid Ethernet address.

RDPBoOm handles its own DHCP and IP traffic. Avoid a second resident TCP/IP stack competing for the same packet types. A missing packet driver during the early SYS banner can be normal. Check again after `AUTOEXEC.BAT` has finished.

### 5. Install a DOS mouse driver

For mouse control, DOS needs an installed **INT 33h** mouse driver. The SYS uses that interface for both PS/2 and serial mice. Keep your working driver if you have one. Otherwise, copy a compatible driver such as [CuteMouse](https://help.fdos.org/en/hhstndrd/base/ctmouse.htm) into `C:\MOUSE`. Select **one** example for `AUTOEXEC.BAT`.

| Physical mouse on the DOS PC | Example command | Serial KVM connection |
| --- | --- | --- |
| PS/2 | `C:\MOUSE\CTMOUSE.EXE /P` | COM1 or COM2. `/P` prevents serial scanning. |
| Serial on COM2 | `C:\MOUSE\CTMOUSE.EXE /S2` | Reserve COM1 and IRQ4 for KVM. |
| Serial on COM1 | `C:\MOUSE\CTMOUSE.EXE /S1` | Reserve COM2 and IRQ3 for KVM. |

A serial mouse and KVM must never share a UART **or its IRQ**. Avoid automatic mouse scans on a port reserved for the cable. Verify the physical mouse in EDIT before testing remote clicks. You can still use the keyboard and screen without a mouse driver.

## Boot profiles

Use **one** of the following lines in `C:\CONFIG.SYS`. Replace `KEY32` every time. Keep the entire line on one physical line. The startup examples use COM1 at 9,600 baud and packet interrupt 60h where applicable.

### A. Serial only, no network card

Use the **COM** build to save conventional memory, or **FULL** if you plan to enable Ethernet later.

```ini
DEVICE=C:\RDPBOOM.SYS /COMONLY /COM1 /BAUD=9600 /KEY=KEY32
```

Use a dedicated **RS-232 null-modem cable**. A modern PC may need a USB-to-RS-232 adapter. A straight-through cable or a TTL serial adapter is unsuitable. Use **9600, 8 data bits, no parity, 1 stop bit, no flow control**. The two port numbers are independent. For example, DOS COM1 can connect to Windows COM14. The 8250 and 16550A are both supported.

No packet driver or DHCP server is required. Load the mouse driver if needed. Expect **COM listening** and choose **Serial** in the browser.

### B. Ethernet only

Use **FULL** and the packet driver. This is a good choice if a mouse or modem already occupies the serial ports.

```ini
DEVICE=C:\RDPBOOM.SYS /LANONLY /DHCP /PKT=60 /KEY=KEY32
```

For an isolated network without DHCP, choose an unused private IPv4 address on the browser PC's subnet, outside the DHCP pool. Replace the address in this example as needed.

```ini
DEVICE=C:\RDPBOOM.SYS /LANONLY /IP=192.168.1.50 /PKT=60 /KEY=KEY32
```

Expect **LAN IP ready** and **COM off**. Choose **Network** in the browser.

### C. Both cables, Ethernet first

Use **FULL**. This is the recommended starting point for a 286 with a network card, a free COM1 port and a PS/2 mouse.

**CONFIG.SYS**

```ini
DEVICE=C:\RDPBOOM.SYS /AUTO /COM1 /BAUD=9600 /DHCP /PKT=60 /KEY=KEY32
```

**AUTOEXEC.BAT** additions for the example 3Com card and PS/2 mouse

```bat
C:\NET\3C5X9PD.COM 0x60
C:\MOUSE\CTMOUSE.EXE /P
```

Expect **Auto (LAN first)**, **LAN IP ready** and **COM listening** when both links are ready. Serial can work while DHCP is still waiting. Choose **Automatic** with **Network** as the first choice in the browser.

### D. Both cables, serial first

Use **FULL** with the same hardware drivers as profile C. Prefer serial if the LAN is only a backup.

```ini
DEVICE=C:\RDPBOOM.SYS /AUTO=COM /COM1 /BAUD=9600 /DHCP /PKT=60 /KEY=KEY32
```

Choose **Automatic** and **Serial** as the first choice in the browser. The two preferences are independent. See [Switching links](#switching-links).

### E. Start with remote access off

```ini
DEVICE=C:\RDPBOOM.SYS /OFF /KEY=KEY32
```

Both listeners stay off until someone at the DOS keyboard selects a link. The SYS remains loaded. Use `ECHO TCOM>RDPINFO` for serial, or `ECHO TLAN>RDPINFO` for Ethernet on FULL. With neither link available, the machine continues to run locally.

## First connection

### Check the DOS side

1. Save the startup files. Leave the browser disconnected, reboot DOS and wait at an idle **80 × 25** prompt for a few seconds.
2. Type the first command below. Use the second for Ethernet and the third for serial. Type the commands exactly, with **no space before `>`**.

```bat
ECHO TSTA>RDPINFO
ECHO IP>RDPINFO
ECHO SSTA>RDPINFO
```

A healthy dual-link machine can show the following line.

```text
KVM mode: Auto (LAN first) | LAN IP ready | COM listening
```

`COM pending` can appear briefly while DOS finishes starting. The serial listener waits for DOS idle and a stable interrupt vector before taking the UART. `COM status 1` means it is listening. `LAN IP ready` means the driver has an address. It cannot tell you whether the cable is plugged in.

### Make a request from the browser

Open the matching HTML in desktop Chrome or Edge and select **Text KVM**. **Try offline sample** lets you explore the controls without contacting a DOS PC.

| Mode | What to select |
| --- | --- |
| **Network** | Replace the prefilled address with the output of `ECHO IP>RDPINFO`. Use a private address in `10.x.x.x`, `172.16.x.x` through `172.31.x.x`, or `192.168.x.x`. The console uses WebSocket over TCP 8086. |
| **Serial** | Select the configured speed. Close terminal programs and other tabs using the adapter. When prompted, select the serial port on the **modern PC**. |
| **Automatic** | Pick **First choice**, enter the settings for that link and follow the button label for network or serial access. |

Paste the 32 digits into **Driver key**. Click **Request access** or the corresponding **Request network access** or **Request serial access** button. Grant the browser permission for the selected local connection if prompted. Only one viewer can own a session.

### Approve or refuse at the physical DOS keyboard

| What you see or hear | What to do |
| --- | --- |
| Three short beeps and a box marked **LAN TEXT** or **COM TEXT** | Check the requested link and permissions. If nobody you trust asked to connect, press **Esc**. |
| **F10 Wait** | Release the keys and let the display settle. Avoid typing during this short interval. |
| **F10 Allow once** | Press and release **F10** locally. Two rising notes indicate approval. This grants one session. |
| **Esc Deny** or the 30-second countdown expires | The request is declined. A low note normally signals refusal. The requester must try again. |

The speaker can be silent if another program is using it. Read the popup before approving. A sound alone in graphics mode does not authorize a text session.

**First test.** At the DOS prompt, leave the command line empty. Wait until the browser shows **Connected**, a current DOS screen and the lock indicators. Send `7` from the on-screen keyboard, then **Backspace**. The character should appear and disappear without running a command. Try `DIR` next. For a mouse test, open EDIT locally with a blank document, dismiss its welcome box and try moving the pointer.

### End the session

- In the browser, click **Disconnect**.
- On the DOS keyboard, hold **Ctrl + left Shift + right Shift** together to stop sharing, even inside an application.
- At a DOS prompt, type `ECHO STOP>RDPINFO`. Check `TSTA` afterward. If serial was released, use `ECHO SCOM>RDPINFO` in a serial-enabled profile.

An active session has no fixed total time limit. Inactivity, loss of communication, an explicit stop or a fault can still close it.

## Keyboard and mouse

**Keyboard.** Click **Use my keyboard** or use the on-screen US 101 layout. Tap a virtual **Ctrl**, **Alt** or **Shift** to latch it, press the target key, then tap the modifier again or choose **Release all**. Hold a virtual key to repeat it. The Num, Caps and Scroll indicators reflect DOS lock state. Physical **Esc** and **Tab** leave browser typing mode. Use the on-screen keys to send those keys to DOS. Reset combinations such as **Ctrl+Alt+Del**, Break and Pause are blocked.

**Mouse.** The yellow outline shows the DOS pointer. The screen must be current and mouse polling must be enabled.

| Goal | Browser action |
| --- | --- |
| Move | Select **Move pointer**, then choose a text cell. |
| Click | Move to the target, choose **Arm one click**, then **Left**, **Middle** or **Right**. |
| Select text | Move to the start. Choose **Drag to cell**, select the end and click **Confirm left drag**. |
| Check a local mouse problem | Release the physical buttons. Choose **Pause mouse polling**, then **Resume mouse polling** and wait for fresh coordinates. |

Local mouse buttons take priority. An application must poll DOS mouse function `INT 33h, AX=0003h` to receive the simulated button state. Seeing a pointer move confirms position reporting only. Clicks and drags may still be unavailable.

**Display.** The console follows the active text page. Start with BIOS mode 03h, 80 × 25. Standard modes 00h and 01h use 40 columns, 02h and 03h use 80, and 07h is monochrome. Extended text rows depend on consistent BIOS and video-memory information. If menu highlights appear gray, select **Bright backgrounds**. Use **Blink attribute (steady preview)** for software that uses the high background bit for blinking. Fast scrolling can skip intermediate lines.

## Switching links

There are two separate choices. DOS `/AUTO` and `/AUTO=COM` decide which link gets first consideration if both have work. The browser's **First choice** decides which route to try first. **A live session never migrates silently.**

To try an Ethernet-to-serial change, start with profile C and both cables attached.

1. Connect over Ethernet and approve with F10. Confirm that the browser shows the current prompt.
2. Unplug Ethernet from the DOS PC while keeping the serial adapter connected. Allow time for the first connection to time out.
3. If offered, choose **Use serial instead**. Otherwise select **Serial** manually. Enter the key again, choose the speed and select the adapter.
4. Approve **COM TEXT** with a fresh F10. Check the screen before sending input. The last action may already have reached DOS. The console discards pending input instead of replaying it.
5. Reconnect Ethernet. The serial session stays on serial. To return, disconnect, wait for the port to close, check the DOS IP and request **Network** again.

The reverse path can offer **Use network instead**. An explicit refusal or a manual disconnect does not trigger another request. If both links fail, use the local keyboard to diagnose the problem.

### Configure Ethernet through the serial cable

This is useful when the Ethernet adapter works but DHCP has not supplied an address. Use **FULL** with `/AUTO` or `/AUTO=COM`, a working packet driver and a dedicated serial link. The compact COM driver has no network service to configure.

1. Disconnect Text KVM and finish closing the browser port. Open **Network & maintenance → Network**. Set the serial speed, click **Open serial port** and select the adapter.
2. Select **DHCP** or **Static IP**. For static address assignment, enter the IPv4 address and subnet mask. Fill in the optional gateway, DNS and ping target only if needed. Click **Arm profile**.
3. At the physical DOS prompt run `C:\RDPCON.EXE /APPLY`. Check the proposed settings on the DOS screen. Wait at least one second, then press and release **F10** to apply or **Esc** to cancel.
4. Wait for the **final** result. Close the maintenance port. Run `ECHO IP>RDPINFO` and `ECHO TSTA>RDPINFO`. DHCP can take time. Return to **Text KVM** and request access using the new address.

`/APPLY` can borrow an idle listener. It requires a compatible AT BIOS keyboard notification (`INT 15h/4Fh`) for physical confirmation. It will refuse the change if confirmation or safe port access is unavailable. The live setting lasts **until reboot**. Edit `CONFIG.SYS` separately to make it permanent. Gateway and DNS fields support diagnostics. Use the same local subnet for KVM.

## Command reference

### CONFIG.SYS options

Options are case-insensitive. Choose exactly one startup profile for a new installation. The five profiles enable the necessary resident services automatically. Keep the boot line short. The parser has a 128-byte input limit including the driver name and terminator.

| Startup profile | Driver | Function |
| --- | --- | --- |
| `/AUTO` | FULL | Enable both links and give LAN priority on a tie. |
| `/AUTO=COM` | FULL | Enable both links and give serial priority on a tie. |
| `/LANONLY` | FULL | Ethernet only. Leave the serial listener off. |
| `/COMONLY` | Both | Serial only. FULL can enable LAN later. COM cannot. |
| `/OFF` | Both | Load the driver with both services off. Only a local command can enable a link. |

| Setting | Meaning |
| --- | --- |
| `/KEY=KEY32` | Required by all five profiles. Substitute your private 32-digit hexadecimal key. |
| `/COM1` or `/COM2` | DOS port. COM1 defaults to I/O 3F8h and IRQ4. COM2 uses 2F8h and IRQ3. The default selection is COM1. `/COM=1` and `/COM=2` are also accepted. |
| `/BAUD=9600` | Serial speed. Supported values are 9600, 19200, 38400, 57600 and 115200. Start at 9600 and increase only after the connection is stable. |
| `/DHCP` | Obtain a LAN address dynamically. This is the default for the network profiles. |
| `/IP=a.b.c.d` | Set a fixed LAN address instead of DHCP. Use one address method at a time. |
| `/PKT=60` | Packet driver software interrupt, in hexadecimal. Valid ranges are `60`–`6F` and `78`–`7F`. Omit the `0x` prefix here. |

Do not combine a profile with `/SCOM` or `/BIOS`. Omit `/IP`, `/DHCP`, `/PKT`, `/LAN` and `/WEB` with `/COMONLY`. The COM edition rejects network settings. `/LANONLY` and `/OFF` reject `/SAUTO`.

<details>
<summary>Legacy startup switches and diagnostic configurations</summary>

These switches support older installations and foreground diagnostics. A bare FULL driver line prints an inventory and does not start a KVM session.

| Legacy setting | Purpose |
| --- | --- |
| `/TX` or `/SNAP` | Enable the older resident serial reporting path. The SYS switch `/SNAP` does not capture a game screen. |
| `/LAN` | Support legacy diagnostics, including startup without a COM port. Use `/LANONLY` for Ethernet KVM. |
| `/IP=…` or `/DHCP` without a profile | Enable basic LAN service including ARP and ping. Add `/WEB` and `/KEY=…` for the keyed browser service. |
| `/WEB` | Legacy browser service. Requires `/IP` or `/DHCP`. Use a key even on an isolated network. |
| `/SCOM` | Legacy standalone serial mode. Provide a key and start listening locally with `ECHO SCOM>RDPINFO`. |
| `/SAUTO` | Request deferred serial startup for a keyed legacy `/SCOM` or `/WEB` setup. Automatic profiles already do this. |
| `/BIOS` | Legacy BIOS serial reports at 9600 baud. Serial KVM uses the interrupt-driven UART. |
| `/LOG` | Enable serial output of text explicitly redirected to `RDPINFO` in a compatible legacy setup. The five modern profiles suppress legacy report and log transmission. |
| `/COM1` to `/COM4`, `/LPT1` to `/LPT3` | Select the legacy ports to report. The default is port 1 of each type. Only COM1 and COM2 support serial KVM. Parallel ports carry no KVM traffic. |

</details>

### Local RDPINFO commands

Type these at the DOS prompt. Changes affect the running driver until reboot. Close the viewer before changing modes. If you see **Busy**, finish any pending approval or transfer and retry. To keep a selection across boots, update the `DEVICE=` line.

| DOS command | Action |
| --- | --- |
| `ECHO TSTA>RDPINFO` | Show the current profile, LAN state and serial listener. |
| `ECHO IP>RDPINFO` | Show the LAN address or acquisition state on FULL. |
| `ECHO SSTA>RDPINFO` | Show serial state, previous fault, line status and FIFO mode. |
| `ECHO AUTO>RDPINFO` | Enable both links, LAN first, on FULL. |
| `ECHO ACOM>RDPINFO` | Enable both links, serial first, on FULL. |
| `ECHO TLAN>RDPINFO` | Switch FULL to Ethernet only and release the serial listener. |
| `ECHO TCOM>RDPINFO` | Switch to serial only. |
| `ECHO TOFF>RDPINFO` | Suspend both services. The driver stays resident. |
| `ECHO SCOM>RDPINFO` | Start or check the listener in a serial-enabled profile. |
| `ECHO SOFF>RDPINFO` | Release the listener for a local utility without selecting a new profile. |
| `ECHO SCLR>RDPINFO` | Discard up to 16 stale bytes and retry startup. Use only on an idle, dedicated cable with the browser disconnected and **Data pending** reported. |
| `ECHO STOP>RDPINFO` | End sharing locally. Recheck the listener afterward. |
| `ECHO DEMO>RDPINFO`, `ECHO BEEP>RDPINFO` | Rehearse the local popup or sound-only prompt without granting anyone access. |
| `ECHO DIAG>RDPINFO`, `ECHO DCLR>RDPINFO` | Display or clear the driver's diagnostic counters. |
| `ECHO REPORT>RDPINFO` | Resend the legacy serial inventory on a compatible reporting setup. |

### RDPCON.EXE options

Use one switch at a time. For example, type `C:\RDPCON.EXE /HW`. Most maintenance functions need the matching driver. Before using a foreground serial utility, disconnect KVM and release the listener with `ECHO SOFF>RDPINFO`. The `/APPLY` command can borrow an idle port. **No RDPCON command is required to share the normal DOS prompt.**

| Command or switch | Purpose |
| --- | --- |
| `C:\RDPCON.EXE` | Show local environment and memory information and attempt a serial status report. |
| `/HW` | Display the hardware inventory locally, even without the SYS. |
| `/MENU` | Open local diagnostics. Pages 1–6 cover the system, network, memory, ports, hardware and drives. **R** refreshes, **S** sends diagnostics to Inspector, **Esc** exits. |
| `/APPLY` | Review and apply a live LAN profile from the serial maintenance pane. |
| `/LAN`, `/NET`, `/DHCP` | Run foreground network tests using a new serial profile, stored settings or a DHCP test respectively. These require a free packet driver. Use a separate diagnostic boot without resident LAN ownership. |
| `/SNAP` | Send a system and interrupt-vector report to Inspector. |
| `/TEXT` | Export one text screen after local confirmation with **Y**. Requires the legacy `/TX /LOG` setup and a free serial port. |
| `/XFER` | Foreground serial transfer. **S** sends `RDPOUT.DAT`, **R** receives `RDPIN.DAT` in the current directory without overwriting it. The separate **G** diagnostic is a local, single-frame export for selected modes. It provides no live graphics KVM. |
| `/MAJ` or `/UPDATE` | Install one compatible owner-signed `.RBU` package. Back up first, disconnect viewers and run from the system drive. Installation follows verification and a ten-second countdown. Esc cancels. Reboot after a SYS replacement. Raw EXE, SYS and ZIP files are for manual installation. |
| `/DEMO`, `/LAB` | Rehearse the consent box or an offline session. The demo time limit applies only to the rehearsal. |
| `/RAM` | Measure memory before, during and after a local prompt. |
| `/PLAY GAME.EXE` | Run a local memory-integrity experiment with an 8.3 EXE or COM name in the current directory. Normal applications need no launcher. |
| `/MARK` then `/STAT` | Measure DOS idle timing around an application. |
| `/GMON` then `/GEND` | Measure conventional memory and timing around an application. Run both commands from the same directory. |

## Troubleshooting

### The screen updates but the keyboard or mouse does nothing

Start by checking the **physical** controls. A working local keyboard, moving yellow pointer or successful ping confirms only part of the connection. DOS may be busy inside a program, the program may read input directly, or a menu may use a different input loop.

1. Stop sending input. If the browser reports **DOS was busy** or an unconfirmed request, inspect the real screen. The last action may already have run.
2. Close the menu locally, or save your work and return to the DOS prompt. Wait for a verified text page and lock state. Reconnect if necessary.
3. Repeat the `7` and **Backspace** test. If it works at the prompt but fails in the application, use that application in monitoring mode. A mouse driver cannot make every application accept remote clicks.

### RDPCON /MENU says RDPINFO unavailable

This can happen while COM is listening, even in `/COMONLY`. Disconnect the browser. At DOS, release the listener, wait for **COM released**, then open the menu.

```bat
ECHO SOFF>RDPINFO
C:\RDPCON.EXE /MENU
```

Exit with **Esc**. If your profile allows serial, restart the listener and check it.

```bat
ECHO SCOM>RDPINFO
ECHO SSTA>RDPINFO
```

If the profile is **Off**, select an active profile first. If the device still cannot be reached, check the boot banner, the filename and the `DEVICE=` line.

### Connection and startup checks

| Symptom | What to check |
| --- | --- |
| No popup | Return to a stable text prompt, let scrolling finish and release the keys. Check the profile, key and selected link. Try `ECHO DEMO>RDPINFO` locally. |
| Waiting for DHCP | Check the packet driver, interrupt number, cable and DHCP server. For a fixed address use `/IP=`. In Auto you can still try serial. |
| Ping replies but no picture | Check TCP 8086, the private address, key, local approval and browser permissions. Close other viewers and maintenance sessions. |
| COM pending | Wait at the prompt. If a startup program prevents DOS from idling, put `ECHO SCOM>RDPINFO` after the hardware drivers and before that program in `AUTOEXEC.BAT`. |
| COM unavailable or off | Check for another user of the port or IRQ. Close the browser port. Correct the conflict before retrying `SCOM`. Only use `SCLR` for confirmed stale data on a dedicated cable. |
| Serial drops during a program | Check `SSTA`. Reconnect if listening, or use `SCOM` if off and available. Start at 9600 on both ends. Delayed interrupts can still lose characters. |
| Web Serial unavailable | Use desktop Chrome or Edge with [Web Serial support](https://developer.chrome.com/docs/capabilities/serial). Check site permissions, adapter drivers and other tabs. Finish **Retry port release** or close the old tab. |
| Wrong file or invalid boot options | Verify the SYS edition and size, the 32 hex digits and the single profile. Remove conflicting switches. Restore your backups from a recovery boot if necessary. |

**Serial status** · `0` off · `1` listening · `2` request or session · `3` fault. **Last fault** is historical and can remain nonzero after a successful reconnection.

| Fault bit (hex) | Meaning |
| --- | --- |
| `01` | UART line error. `LSR 02` indicates overrun, `04` parity, `08` framing and `10` break. |
| `02` | Software receive queue full. |
| `04` | Stuck interrupt. |
| `08` | Another handler or UART configuration conflicts with the active driver. Resolve the conflict locally before rebooting. |
| `10` | Known mouse conflict. Move the mouse or cable to a separate port and IRQ. |

`FIFO mode OFF` is valid for an 8250 or a 16550A with its FIFO disabled. It does not identify the chip.

## How it works

The hardest part of building this project was keeping a connection alive **while DOS was running something else**. On the test 286, opening EDIT once stopped even ping replies. DOS applications do not have to give a background program regular time to run. A blocking foreground utility would also prevent you from using the very program you wanted to control.

The resident SYS does a little work at a time. The timer (INT 08h) keeps it moving when DOS idle notifications (INT 28h) are scarce. BIOS keyboard calls (INT 16h) provide additional chances to deliver input. It can service the link and read a text page while a foreground program owns the screen. Injecting a key or calling a mouse driver has stricter timing requirements. When it cannot safely do that work, the driver can refuse input even while the display continues to change. That is why an EDIT menu can be visible and still require the physical keyboard.

A second problem was drawing the consent box over applications that constantly repaint. For example, saving and restoring the same old rectangle on every timer tick would cause flicker and could erase a line the application just wrote. The driver tracks the active text page and the cells covered by the box. It checks for changes, refreshes the overlay and restores the underlying text when the request ends. During sharing, it sends changed text regions instead of continuously shipping full screens. Serial records carry sequence numbers and checksums so the receiver can detect gaps and duplicates.

Finally, every resident byte comes out of the memory available to DOS applications. The 8086 assembly code reuses storage across startup, approval and streaming. Typical simulated resident sizes are **28,928 bytes** for FULL with an explicit profile and **20,384 bytes** for COM, before the separate packet and mouse drivers. These differ from the file sizes. Use `MEM /C` where available to check your own machine.

## Project files

- [Windows 11 build guide](RDPBoOm8086-1.90F-Lab/BUILD-WINDOWS-11.md) · Build the SYS and EXE from source.
- [Technical notes](RDPBoOm8086-1.90F-Lab/README.md) · Memory layout, serial protocol and hardware limitations.
- [Source and offline tests](RDPBoOm8086-1.90F-Lab/Source/) · [Test results](RDPBoOm8086-1.90F-Lab/TESTS.txt) · [SHA-256 checksums](RDPBoOm8086-1.90F-Lab/SHA256SUMS.txt)
- [GNU General Public License v3.0](LICENSE)

