# RDPBoOm8086 1.90F LAB

Text KVM over Ethernet or a dedicated serial cable. The SYS and DOS companion use 8086 assembly. The browser and build tools run on the modern PC. This build is unsigned and has been tested in simulation. No private keys, configured driver keys, signed updates or machine-specific settings are included.

## Direct serial service

This build keeps the direct interrupt-driven UART and whole-frame Web Serial writes from 1.90D. The serial KVM does not use the older INT 14h backend. The historical /BIOS switch is available for standalone legacy diagnostics only. Keep it off the KVM line. The installed speed and the browser speed must match.

## Choose the right files

Use `FULL/RDPBOOM.SYS` for all five profiles, `RDPCON.EXE` 1.40 for maintenance and `RDPBoOm8086-Console190F.html` on the modern PC. Only install one SYS. The COM edition has no resident LAN service.

| Driver and boot options | File bytes | Estimated resident bytes |
| --- | ---: | ---: |
| FULL with any explicit profile, normal BIOS memory count and no /LOG | 29,128 | 28,928 |
| FULL with explicit profile and /LOG or delayed BIOS memory count | 29,128 | 29,696 |
| FULL with legacy /WEB and DHCP | 29,128 | 29,696 |
| FULL with legacy /WEB and static /IP, or standalone /SCOM | 29,128 | 28,928 |
| COM with /COMONLY, /SCOM or /OFF | 21,178 | 20,384 |
| RDPCON.EXE 1.40 | 26,272 | 0 after a normal exit |

These estimates use the end address returned by simulated DOS INIT, rounded up to a paragraph, plus 16 bytes for the allocation header. DOS memory managers may account for allocations differently. Changing the profile after startup does not return memory to DOS. With normal /AUTO and DHCP, the reduction from the 32,064 bytes of 1.90D is 3,136 bytes. The COM build saves 3,920 bytes over its previous 24,304. Only the SYS savings carry over into games launched normally.

## Memory layout in 1.90F

This pass saves another 992 resident bytes in normal Full /AUTO, 976 in dedicated COM and 1,696 bytes in the foreground companion compared with 1.90E. The upgrade can go directly from Full 1.90D and RDPCON 1.38. Hardware confirmation is still pending.

- Full places both UART rings in the 256 bytes after the viewer area once the boot parser has returned. A separate stack, when needed, starts above both rings. The UART never uses the parser during startup. The layout saves 256 bytes of disk space with the same runtime storage capacity.
- The driver uses common paths for lock-state reports, text geometry, network masks and diagnostic counters. It checks ownership again before committing changes and preserves the original consent timeout. The browser protocol is unchanged.
- The companion uses common printing, validation and packet-driver routines. It pads the aligned BIOS labels at display time. Tests compare the rendered labels with the previous release.

- The 848-byte approval area shares the end of the viewer storage. Authorization ends before streaming begins. Checks exclude outstanding transfers. The Full driver still has a 1,536-byte viewer area and the COM edition has 1,280 bytes. The 128-byte UART queues retain their capacity.
- The private stack remains 768 bytes. Explicit Full profiles can use code and data for legacy serial output that can no longer run once these profiles are selected. Logging or a pending BIOS memory count keeps the stack separate. Legacy static mode borrows the dormant DHCP area. The COM build reuses startup storage for the UART rings and stack.
- The driver uses one table-free CRC routine for serial records, legacy reports and text fragments. The 8086 assembler shortens eligible jumps and uses sign-extended immediate operands only for matching literals. Build checks preserve old images.
- RDPCON reuses memory across exclusive command paths. The EXE saves 5,840 bytes on disk and during ordinary DOS operation. Its reduced /PLAY parent and the /MAJ transfer buffer retain their capacity.
- There are 3,640 bytes left under the 32,768-byte SYS image limit. This is a file size limit for the updater. It is separate from free conventional RAM. This package supports text KVM only.

## Startup and local controls

Keep the working boot configuration, a boot disk and a copy of both old binaries. Use the matching owner-signed packages for remote installation. Do not pass this archive or its raw files to /MAJ. For the direct upgrade from Full 1.90D and RDPCON 1.38, install RDPCON 1.40 first with the existing updater. Then install FULL 1.90F with installer ID 1.96. The backups are RBE008C.BAK and RBS00C4.BAK. For this migration keep the existing network and key settings, disconnect viewers and switch temporarily to LAN only with `ECHO TLAN>RDPINFO`. Confirm the mode and address before transfer. Keep the serial cable idle until both updates are confirmed. Restart once after the second installation. The CONFIG.SYS profile then resumes. Never load the COM image on a machine that needs a LAN recovery path.

For a dedicated COM1 null-modem cable and DHCP on FULL, a CONFIG.SYS line can use the following form. Replace KEY32 with the locally configured 32 hexadecimal digits. Retain any matching packet driver settings for this machine.

    DEVICE=C:\RDPBOOM.SYS /AUTO /COM1 /BAUD=9600 /DHCP /KEY=KEY32

The original /WEB, /SAUTO and /SCOM options remain available. Old lines without a new profile retain manual activation unless /SAUTO is present. For a first test on a configured FULL /WEB system with a dedicated COM port, switch with `ECHO AUTO>RDPINFO` after boot. That choice lasts until restart.

| Startup option | Change locally in DOS | What the driver does |
| --- | --- | --- |
| /AUTO | ECHO AUTO>RDPINFO | Serve either link. Give LAN the first opportunity when both have data. |
| /AUTO=COM | ECHO ACOM>RDPINFO | Serve either link. Process serial first on a tie. |
| /LANONLY | ECHO TLAN>RDPINFO | Release the serial KVM listener and suppress serial output from the driver. |
| /COMONLY | ECHO TCOM>RDPINFO | Stop Ethernet processing. FULL can enable it later with AUTO, ACOM or TLAN. |
| /OFF | ECHO TOFF>RDPINFO | Release COM and suspend both services until an explicit local selection. |

- `ECHO TSTA>RDPINFO` shows the mode, LAN address state and serial listener. `ECHO IP>RDPINFO` shows the current address. An IP address cannot prove the cable is connected. Use `ECHO SSTA>RDPINFO` for detailed UART status.
- Disconnect before switching modes. A session, pending approval, unfinished packet callback or update can return Busy. `ECHO STOP>RDPINFO` and Ctrl with both Shift keys remain available for a local stop. A stop can release the serial port.
- Network startup uses DHCP if neither /DHCP nor /IP is supplied. For a static profile use /IP with a free unicast address instead of /DHCP. At boot /COMONLY excludes explicit network switches. FULL can later start its dormant DHCP service. The COM binary and legacy /SCOM only support serial and off.
- Do not mix a new mode with /SCOM or /BIOS. Use just one new mode. /LANONLY and /OFF exclude /SAUTO. All five require a driver key. Explicit modes suppress legacy log and inventory transmission to protect an occupied or rejected UART.
- If both channels are unavailable there is no remote session. The automatic modes check for an absent packet driver about once per second, then run normal address acquisition. No live session moves when a preferred link returns. In OFF the timer and keyboard hooks pass through. No automatic probe wakes the driver. Already bound packet handles remain reserved until reboot and decline frames while disabled.
- If COM acquisition fails, the automatic modes keep the LAN path available. A failed local switch to TCOM preserves the prior mode. Resolve the conflict locally and enable the listener explicitly. Never share a UART or its IRQ with a mouse, modem or other adapter.

## Using the local menu

While the serial listener owns the port, the ordinary 77-byte state request from RDPCON /MENU may report RDPINFO unavailable. Close the viewer. On DOS use `ECHO SOFF>RDPINFO` and wait for COM released. Open `C:\RDPCON.EXE /MENU`, exit with Esc and restore listening with `ECHO SCOM>RDPINFO` if the profile permits serial. Do not use SCLR to release an active port. The dedicated /APPLY command uses a separate loan protocol.

## Serial startup and IRQ conflicts

With /AUTO, /AUTO=COM, /COMONLY or /SAUTO the loader schedules one attempt. It leaves the COM interrupt vector, UART and IRQ mask alone while CONFIG.SYS is loading. The first usable INT 28h idle notification enables the timer check. Two eligible timer visits must see the same vector. A changed address restarts observation. The driver saves the final vector and restores it on normal release. The timer takes the port only if the existing port, IRQ and mouse checks pass. There is no automatic discard or automatic retry after a hardware refusal.

1. Leave the browser disconnected until the DOS prompt. A brief COM pending indication is normal. Run `ECHO TSTA>RDPINFO` and `ECHO SSTA>RDPINFO` after the prompt. Expect COM listening and status 1 on an idle, dedicated port.
2. A program that starts before DOS signals idle may keep the listener pending. In that case place `ECHO SCOM>RDPINFO` after the other drivers and before the program in AUTOEXEC.BAT. This is an explicit local attempt and still checks the IRQ and the UART. SOFF or STOP cancels a pending request. Explicit local profile changes supersede it.
3. If COM stays off, consult TSTA for the refusal. Data pending means that the port already held a byte when the driver tried to start. See the serial recovery instructions below. Correct the conflict before a manual retry. No software can prove that an unused-looking port is dedicated. A second driver or a serial mouse can still claim the device later.
4. If another component replaces the vector after activation, the service reports COM fault and fault bit 08. The same bit covers an unexpected UART divisor latch. The service drops any serial grant and queued input. It does not overwrite a successor vector or remove the resident handler. A successor can still chain to that handler. Do not assume the UART has been released.
5. In FULL with the LAN service already bound and ready, the fault path allows a masked state snapshot and the LAN update protocol. It hides the COM endpoint from RDPCON. Serial fallback, a new COM loan and /APPLY remain blocked. If needed, restart with /LANONLY to isolate serial before maintenance. COM-only installations require local recovery.

The boot simulation uses a synthetic change to the same IRQ4 address observed on the 286. That address alone cannot identify the other component or prove when it ran. Physical startup, sustained speed and behaviour with EDIT still require a hardware check.

## Connect and change links

Use the HTML in a Web Serial capable browser for serial access. Use trusted, isolated links only. The protocol transports screen data, the key and input in cleartext. Keep the key local.

1. Select **Automatic** and choose the first link, or select **Network** or **Serial** to use just that link. The browser preference and DOS scheduling preference are separate. Browser status only describes what this tab has observed.
2. Enter the IP address or the actual serial speed and the driver key. Request access. For serial, select the matching Windows port. Windows COM14 can connect to DOS COM1. Use 9600 baud, 8 data bits, no parity, one stop bit and no flow control for the first test.
3. On DOS, check LAN TEXT or COM TEXT. Wait for Allow once and press F10. Esc or an unanswered prompt declines access. Keyboard and mouse controls require a verified screen and lock state.
4. If the connection fails, Automatic offers the other available route. Finish closing the first port. Select the suggested route, check the settings and make a new request. If the previous session has not yet timed out, wait for it to close or stop it locally. A fresh F10 is required. An explicit denial or manual disconnect does not start another attempt.
5. Verify the displayed screen before typing again. A key or click may already have reached DOS. The console clears pending input and never replays these actions. Active sessions have no fixed total duration. The normal inactivity and approval timeouts remain.

The SYS restricts access to one viewer. The first accepted request owns the common viewer until the request or session ends. A busy or invalid network packet cannot indefinitely starve an available COM request. A valid DHCP renewal keeps the existing address and session. The driver attempts renewal at half of the conservative lease and rebinding at seven eighths. A matching negative reply or expiry clears the address and the LAN session. A serial session continues independently. The lease clock uses 18 ticks per second with a 65,535 second cap. A replaced packet driver vector is a fault, and the SYS will not overwrite it to reacquire the adapter.

## Change the network over serial

Use FULL with both transports allowed and a bound Ethernet packet driver, even if no DHCP server is answering. The KVM listener and foreground serial protocol cannot own a port simultaneously.

1. Disconnect the KVM. Open **Network & maintenance** and select the same cable and speed. Arm a DHCP or static profile. A static profile contains the IPv4 address, subnet mask, gateway, ping target and DNS fields.
2. At the DOS console run `RDPCON /APPLY`. RDPCON 1.40 can borrow a quiet serial listener from 1.90F. It refuses an active session, pending byte, partial request or conflicting IRQ. An already released port stays released.
3. Review the local address, mask and gateway or the request to start DHCP. Wait a second and press and release F10 locally to confirm. Esc cancels. This maintenance confirmation requires an AT BIOS supporting the existing INT 15h/4Fh keyboard notification. On unsupported machines the update is refused. The transport selection commands remain available.
4. A candidate receipt is separate from the final result. A successful DHCP change starts discovery and clears the old address. Check `ECHO IP>RDPINFO` for the lease. The static profile is stored in RAM for diagnostics. The resident service uses the local address for its replies. This does not add a router or DNS client.
5. Close the browser maintenance port and verify `ECHO TSTA>RDPINFO`. RDPCON attempts to return a borrowed listener after success or refusal. If an interrupted utility or an ownership conflict prevents restoration, check `ECHO SSTA>RDPINFO` and use `ECHO SCOM>RDPINFO` only after resolving the cause.

The live change lasts until reboot. CONFIG.SYS stays untouched. A legacy /IP /WEB boot can accept another static address. Boot with a new FULL profile or DHCP to enable switching to DHCP. The foreground /LAN, /NET and /DHCP diagnostics require a free packet driver. For /MAJ and other serial utilities, first disconnect KVM and use `ECHO SOFF>RDPINFO` if the port is still listening.

## Serial compatibility and recovery

The 1.90A hardware test on the 286 showed COM status 2, FIFO OFF and historical fault 01 with LSR 02 after a reconnection. This indicates a receive overrun. The loss of serial continuity while opening EDIT remains under investigation. A missed byte can still require a new session.

The port must be dedicated. Use COM1 at 03F8h with IRQ4 or COM2 at 02F8h with IRQ3. The supported speeds are 9600, 19200, 38400, 57600 and 115200 baud. The configured speed must match on both ends. The simulations do not guarantee sustained throughput on physical hardware.

Both Full and COM builds use the standard COM1/IRQ4 or COM2/IRQ3 register interface. The KVM supports the 8250 single-byte path and a 16550A with its FIFO disabled or already enabled. It does not change the FIFO control register, trigger level or PIT frequency. A disabled 16550A uses the same single-byte path as the 8250. The driver does not probe for a chip model.

When the FIFO is enabled, the ISR handles the 1, 4, 8 and 14 byte thresholds and the character timeout. After claiming the interrupt it continues reading available bytes below the trigger level within a fixed service budget. Transmission still uses one byte per transmitter-empty event. SSTA shows the FIFO setting sampled at activation. OFF means single-byte operation, and does not identify the chip. Three dashes mean the port is inactive.

Test coverage includes 128 simulated receive bursts with optional simultaneous transmission, a reference 8250, a 16550A in compatibility mode, and all four FIFO levels. The tests exercise the assembled driver, simulated UART interrupts and a modeled serial link. They do not certify timing at a particular baud rate on a physical 8088 or 286. Start at 9,600 bps. When interrupts are delayed long enough to lose a byte, the connection can still end.

## Recovery after an interrupted serial session

The driver keeps a dedicated UART listening after a receive line error or a full software receive queue. It closes the affected session, cancels pending input and requires a new request and local F10. It cannot recover lost bytes or guarantee continuous display when an application delays interrupts. Local stop, mouse IRQ conflicts and a stuck interrupt still stop service. A replacement interrupt vector is never overwritten. If the vector changes while in use, resolve the conflict locally before rebooting.

- `ECHO SSTA>RDPINFO` prints the COM state and last detected fault. State 0 is off, 1 is listening, 2 is a session including a pending approval and 3 is a fault. The last error is historical and survives a successful reconnection until reboot or a subsequent fault. A value of 00 does not exclude an application or protocol timeout.
- Fault bits in hexadecimal are 01 for a UART line error, 02 for a full receive queue, 04 for a stuck IRQ, 08 for a vector or divisor register conflict and 10 for a known mouse conflict. The LSR field retains error bits only. Bit 02 indicates overrun, 04 parity, 08 framing and 10 break.
- With state 1, request access again from the browser. In a serial-enabled profile, state 0 requires `ECHO SCOM>RDPINFO` on DOS. Repeating SCOM on an already armed port reports its state.
- Only if SCOM reports pending data on a dedicated, idle null-modem cable, close the browser connection and use `ECHO SCLR>RDPINFO`. This explicit local command discards up to 16 stale bytes and starts listening if the port passes all checks. It never grants access. Do not use it with a mouse or shared port. Neither normal SCOM nor automatic startup discards pending bytes.
- If a browser input collides with an outstanding serial write, the console refuses the input and reports it. Check the screen before typing again. The browser ignores up to 512 leading bytes before the first synchronization marker only. CRC and record checks remain mandatory. **Retry port release** is available after a failed close. Close the tab if a pending release does not complete.

## Ordering, integrity and recovery

The 1.90F serial KVM requires the matching HTML. The original LAN KVM and foreground maintenance formats are separate. Serial KVM uses A5 5A, type, sequence low word, payload size, 32-bit session identifier, sequence high word, payload and CRC-16/MODBUS over the header after the sync bytes and the payload. Numeric fields are little endian. The session identifier isolates stale traffic. It is not an encryption or authentication mechanism.

- The DOS sender retains one immutable fragment. An exact ACK releases it. Missing ACKs allow up to three retransmissions at approximately 24, 60 and 96 BIOS ticks without renewing the original inactivity deadline. Healthy sessions have no total duration limit.
- The browser buffers up to three future records and only delivers contiguous verified records. It acknowledges a recent duplicate again without rendering it twice. Conflicting copies or a gap outside the window terminate the session. An ACK never authorizes another record.
- The browser issues one outstanding input request. It never retries a key or click. DOS ignores old duplicate inputs, rejects gaps and does not release a newer screen on an old ACK. After a lost input, verify the DOS display and reconnect if the outcome is unclear. The driver cannot undo an action already accepted.
- Serial reads may split or combine packets arbitrarily. If bytes inside a packet are lost or scrambled, the receiver cannot infer the missing byte order. Framing and CRC checks reject invalid data, and the session may need a new local approval. These are simulated link faults, not measurements of VirtualHere.
- Type 81h carries viewer data, 82h independent input replies, 83h compressed text. The compression reuses the existing viewer buffer and only sends a packed record when it is smaller. A synthetic 80 by 25 update with repeated attributes used 2,305 instead of 4,174 payload bytes. Other content may have different results. The reserved 90h to 9Fh range remains unused for future graphical snapshots.

## Rebuild and verify offline

Run the following commands from Source with Node.js. The bundled assembler targets the 8086 instruction set. The 181 and 190 filenames are internal compatibility names.

    node SOURCES/build-view181.js
    node SOURCES/build-rdpcon140.js
    node SOURCES/build-console190.js
    node SOURCES/verify190.js

The current SYS files are written to VIEW190/FULL and VIEW190/COM. The companion is SOURCES/dist/RDPCON140.EXE. The page generated as RDPBoOm8086-Console190.html is identical to the 190F page at the release root. The historical images elsewhere in Source are inputs for the older regression fixtures and console builder. Install only the matching release files from the package root and chosen driver folder.

Tests include 9,240 display layouts per image, reply framing, counter snapshots, profile masks, guarded storage reuse, 80 by 60 text pages on both links, high memory initialization, 65,536 serial CRC states per build, assembler boundaries and simulated D and E to F updates. Other offline checks cover startup, local mode changes, concurrent requests through the BIOS and timer paths, link failures and recovery, DHCP renewal, IRQ and FIFO behaviour, the foreground companion, device requests, update formats and browser simulations. The tests do not open the host serial port, contact a DOS system, sign an update or write a DOS boot file.
