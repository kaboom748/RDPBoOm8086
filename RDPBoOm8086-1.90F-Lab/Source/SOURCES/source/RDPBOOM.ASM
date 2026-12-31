; RDPBoOm8086 1.34 LAB. Local timing and memory diagnostics, based on SYS 1.22.
; NASM -f bin RDPBOOM.ASM -o RDPBOOM.SYS
cpu 8086
bits 16
org 0
    dw 0xffff, 0xffff
attr:
    dw 0xc800
    dw strategy, driver
    db 'RDPINFO '
reqOff:
    dw 0
reqSeg:
    dw 0
%ifdef OPT190F
; Both bytes must be clear before a background visit. The aligned
; word test is a single read and does not modify either owner.
driverBusy:
    db 0
idleLock:
    db 0
%endif
strategy:
    mov [cs:reqOff], bx
    mov [cs:reqSeg], es
    retf
%ifdef APP170C
%ifdef OPT190F
%else
driverBusy:
    db 0
%endif
%ifdef APP181
%ifdef APP190
; Shared with the resident transport arbiter. Zero keeps legacy behaviour.
; 1 AUTO, 2 AUTO=COM, 3 LANONLY, 4 COMONLY, 5 OFF.
trMode:
    db 0
; Resident one-shot. INIT storage is gone before the first DOS idle.
skBootWait:
    db 0
%endif
skOnly:
    db 0
skArmed:
    db 0
skLive:
    db 0
%endif
%endif
driver:
    pushf
%ifdef APP170C
    inc byte [cs:driverBusy]
%endif
    push bp
    push ax
    push bx
    push cx
    push dx
    push si
    push di
    push es
    push ds
    cld
    push cs
    pop ds
%ifdef FULL170
    les bx, [reqOff]
%else
    mov bx, [reqOff]
    mov es, [reqSeg]
%endif
    ; One return address serves all command handlers.
    call issue
    pop ds
    pop es
    pop di
    pop si
    pop dx
    pop cx
    pop bx
    pop ax
    pop bp
%ifdef APP170C
    dec byte [cs:driverBusy]
%endif
    popf
    retf
issue:
    mov al, [es:bx+2]
    mov word [es:bx+3], 0x0100
    or al, al
    jne short regular
    jmp near startup
regular:
%ifdef FULL170
    cmp al, 3
    jb short invalidIO
    je short fetchState
    cmp al, 4
%else
    cmp al, 3
    je short fetchState
    cmp al, 12
    je short fetchState
    cmp al, 13
    je short openPort
    cmp al, 14
    je short closePort
    cmp al, 4
    jb short invalidIO
%endif
    je short eof
    cmp al, 6
    jbe short emptyInput
    cmp al, 7
    je short done
    cmp al, 9
    jbe short localWrite
%ifdef FULL170
    cmp al, 12
    jb short done
    je short fetchState
    cmp al, 13
    je short openPort
    cmp al, 14
    je short closePort
%else
    cmp al, 11
    jbe short done
%endif
invalidIO:
    mov word [es:bx+3], 0x8103
done:
    ret
emptyInput:
    mov byte [es:bx+4], 3
    ret
eof:
    mov word [es:bx+18], 0
    ret
openPort:
    xor ax, ax
    mov [nbyte], ax
%ifdef MINRAM
    ret
%else
    cmp byte [enableLog], 0
    je short done
    jmp near logClear
%endif
closePort:
    jmp near closeLocal
localWrite:
    mov cx, [es:bx+18]
    mov si, [es:bx+14]
%ifdef MINRAM
    jmp short collect
%else
    cmp byte [enableLog], 0
%ifdef APP190
    jne short tmLogged
    jmp near collect
tmLogged:
%else
    je short collect
%endif
    jmp near logWrite
%endif

fetchState:
%ifdef APP190
    cmp byte [trMode], 5
    je short trBadIO
    cmp byte [skBootWait], 0
    je short trIoReady
trBadIO:
    jmp near ioBad
trIoReady:
%ifdef COM190
%else
    ; A foreground /APPLY may temporarily borrow a quiet COM listener.
    cmp word [es:bx+18], 6
    jne short tmUsual
    cmp byte [lanOwner], 2
    jne short tmUsual
    cmp byte [lanWeb], 1
    jne short tmUsual
    jmp near tmLoan
tmUsual:
%endif
%endif
%ifdef APP181
    ; Keep the legacy foreground companion off an IRQ-owned COM.
    cmp byte [skArmed], 0
    je short skIoAvailable
%ifdef APP190
%ifdef COM190
    jmp near ioBad
%else
    jmp near tmFaultIO
%endif
%else
    jmp near ioBad
%endif
skIoAvailable:
%endif
    mov cx, [es:bx+18]
    cmp cx, 77
    je short regularInfo
%ifdef COM190
    jmp near ioBad
%else
%ifdef APP190
    cmp byte [trMode], 4
    je short trBadIO
%endif
    ; Short serial-only profiles do not retain LAN code or data.
    cmp byte [lanOwner], 0
    je short ioBad
%ifdef APP190
    cmp cx, 28
    jne short apNotRequest
    cmp byte [lanWeb], 1
    jne short ioBad
    jmp near apApply
apNotRequest:
%endif
    jmp near benchIO
%endif
regularInfo:
%ifdef FULL170
    mov dx, es
    les di, [es:bx+14]
    cmp di, 65459
    ja short badMagic
%else
    mov di, [es:bx+14]
    cmp di, 65459
    ja short ioBad
    mov dx, es
    mov es, [es:bx+16]
%endif
    cmp al, 12
    je short storeState
    mov si, control
    rep movsb
%ifdef APP190
    ; Also mask COM on the LAN-only maintenance path after an IRQ loss.
    cmp byte [skArmed], 0
    jne short tmMask
    cmp byte [trMode], 3
    je short tmMask
    cmp byte [trMode], 0
    je short trNotLAN
    cmp byte [uReason], 0
    jne short tmMask
    cmp byte [skMouseConflict], 0
    je short trNotLAN
tmMask:
    sub di, 69
    xor ax, ax
    stosw
    stosb
trNotLAN:
%endif
    ret
storeState:
    mov si, di
    push es
    pop ds
    push cs
    pop es
    ; The fixed, read-only prefix contains the same four magic bytes.
    mov di, control
%ifdef FULL155
    mov cl, 2
    repe cmpsw
    jne short badMagic
%else
    cmpsw
    jne short badMagic
    cmpsw
    jne short badMagic
%endif
    add si, 14
    add di, 14
    mov cl, 59
    cmp byte [cs:lanOwner], 0
    je short saveAll
    mov cl, 16
saveAll:
    rep movsb
    ret
badMagic:
    mov es, dx
ioBad:
    mov word [es:bx+18], 0
    jmp near invalidIO

; Without /LOG, collect only a complete short keyword. No streaming
; buffer or text logging code is resident in this mode.
collect:
%ifdef FULL170
    mov ax, [nbyte]
    mov di, ax
%else
    mov di, [nbyte]
    mov ax, di
%endif
    add ax, cx
    jb short suppress
    cmp ax, 9
    ja short suppress
    mov [nbyte], ax
    add di, plain
    mov ds, [es:bx+16]
    push cs
    pop es
    rep movsb
collected:
    ret
suppress:
    mov word [nbyte], 10
    ret
%include "STATE.INC"

closeLocal:
    ; Point directly at the appropriate buffer. Never copy short log
    ; commands or access the discarded log area in plain serial mode.
    mov cx, [nbyte]
    mov bx, plain
%ifdef MINRAM
%else
    cmp byte [enableLog], 0
    je short special
    cmp byte [aborted], 0
    jne short collected
    cmp word [sequence], 0
    jne short otherText
    mov bx, rawLog
%endif
special:
%ifdef FULL170
    jcxz short collected
%else
    or cx, cx
    je short collected
%endif
%ifdef COM190
%else
    cmp cx, 4
    jne short modeCheck
    cmp byte [lanOwner], 0
    je short otherText
    jmp near tryIP
%endif
modeCheck:
    cmp cx, 6
    jne short reportCheck
    cmp word [bx+4], 0x0a0d
    jne short otherText
%ifdef APP181
    cmp byte [skOnly], 0
    je short skCheckLAN
    jmp near modeLAN
skCheckLAN:
%endif
    cmp byte [lanOwner], 0
    je short modeLegacy
    jmp near modeLAN
modeLegacy:
    mov ax, [bx]
    mov dx, [bx+2]
    mov si, modeList
    mov cl, 8
modeNext:
    cmp ax, [si]
    jne short noMode
    cmp dx, [si+2]
    je short yesMode
noMode:
    add si, 5
    loop modeNext
    jmp short otherText
reportCheck:
    ; DOS ECHO appends CR/LF. Retain the original spelling as an alias.
    mov di, englishKeyword
    cmp cx, 8
    je short reportMatch
    cmp cx, 9
    jne short otherText
    mov di, keyword
reportMatch:
    sub cx, 2
    mov si, bx
matchLoop:
    lodsb
    and al, 0xdf
    cmp al, [di]
    jne short otherText
    inc di
    loop matchLoop
    cmp word [si], 0x0a0d
    jne short otherText
    jmp near serialReport
otherText:
%ifdef MINRAM
%else
    cmp byte [enableLog], 0
    je short textDone
    jmp near dataClose
%endif
textDone:
    ret
keyword:
    db 'RAPPORT'
englishKeyword:
    db 'REPORT'
yesMode:
    mov al, [si+4]
    mov [modeVal], al
    mov ax, [modeCount]
    inc ax
    mov [modeCount], ax
    mov di, modeNum
    call hexword
%ifdef FULL155
    ; Restore the separator overwritten during local collection.
    mov byte [di], 124
    inc di
%else
    ; Skip the separator and mode byte after the sequence number.
    inc di
%endif
    inc di
    mov si, modeWire
sealFrame:
    ; Both mode and log frames end with the same CRC and CR/LF trailer.
    push si
    call frameCRC
    pop si
    mov word [di], 0x0a0d
    inc di
    inc di
    jmp near sendFrame
modeList:
    db 'WSTDSW386EWUNKUWENDXDMD0DDMD1PDMD2TDMD3V'
modeWire:
    db '@RM04|'
%ifdef FULL155
; No serial send can overlap collection of the local command.
plain:
modeNum:
    db '0000|'
%else
modeNum:
    db '0000|'
%endif
modeVal:
    db 'U'
modeCRC:
    db '*0000',13,10
modeEnd:
nbyte:
    dw 0
%ifdef APP190
; All modes need the live inventory, formatting and COM base. Keep them
; below the start of the legacy-only region even when /AUTO is active.
serialBase:
    dw 0
%include "WIREPROC.INC"
%include "SERIAL.INC"
%else
%include "SERIAL.INC"
%include "WIREPROC.INC"
%endif
residentEnd:
; A manager can report a temporary size while loading DEVICEHIGH.
refreshSize:
    int 0x12
%ifdef APP170C
lcSize:
%endif
    cmp ax, 640
    ja short notReady
    or ax, ax
    je short notReady
    mov di, fields+27
    mov bx, 10
sizeDigit:
    xor dx, dx
    div bx
    add dl, 48
    mov [di], dl
    dec di
    or ax, ax
    jne short sizeDigit
    mov byte [pendingKB], 0
    mov si, wire
    mov di, star
    call frameCRC
notReady:
    ret
residentHighEnd:
%ifdef MINRAM
%else
logWrite:
    cmp byte [aborted], 0
    jne short writeDone
%ifdef FULL170
    jcxz short writeDone
%else
    or cx, cx
    je short writeDone
%endif
    mov es, [es:bx+16]
copyLogByte:
    mov di, rawLog
    mov bx, [nbyte]
    add di, bx
    mov al, [es:si]
    inc si
    mov [di], al
    inc bx
    mov [nbyte], bx
    cmp bx, 64
    jb short keepReading
writeBlock:
    push cx
    push si
    call logBlock
    pop si
    pop cx
    jb short writeDone
keepReading:
    loop copyLogByte
writeDone:
    ret

dataClose:
    cmp word [nbyte], 0
    je short sendEnd
    call logBlock
    jb short finishLog
sendEnd:
    call logBlock
finishLog:
    xor ax, ax
    mov [nbyte], ax
logClear:
    mov [sequence], ax
    mov [aborted], al
    ret

; Maximum 1024 x 64 bytes per local capture. End frame = empty body.
; CF is the immediate outcome. Keep aborted for later DOS requests.
logBlock:
%ifdef FULL170
    mov cx, [nbyte]
    mov ax, [sequence]
    jcxz short encodeBlock
    cmp ax, 1024
    jae short failedLog
encodeBlock:
%else
    mov cx, [nbyte]
    or cx, cx
    je short encodeBlock
    cmp word [sequence], 1024
    jae short failedLog
encodeBlock:
    mov ax, [sequence]
%endif
    mov di, seqText
    call hexword
    mov si, rawLog
    mov di, payload
%ifdef FULL170
    jcxz short encodeEnd
%else
    or cx, cx
    je short encodeEnd
%endif
encodeLoop:
    lodsb
    call hexbyte
    loop encodeLoop
encodeEnd:
    mov si, logWire
    call sealFrame
%ifdef FULL170
    jb short failedLog
    inc word [sequence]
%else
    cmp byte [result], 0
    je short failedLog
    mov ax, [sequence]
    inc ax
    mov [sequence], ax
%endif
    xor ax, ax
    mov [nbyte], ax
    ret
failedLog:
    mov byte [aborted], 1
    stc
    ret

aborted:
    db 0
sequence:
    dw 0
logWire:
    db '@RL03|'
seqText:
    db '0000|'
payload:
    times 64 db 0
rawLog:
    times 64 db 0
    db '*0000',13,10
%endif
residentLogEnd:
%ifdef APP190
%ifdef COM190
%else
; No INT 28h, IRQ0 or INT 16h hooks are installed until trShow returns.
; When legacy TX, size refresh and /LOG are all unavailable, their
; region and this INIT banner hold the normal 768-byte private stack.
%include "TRSHOW.INC"
    align 2, db 0
idleStackTop:
%endif
%endif
; Only a LAN profile retains this branch. BX addresses exactly four
; bytes in plain or rawLog. A non-command still follows the /LOG path.
%ifdef COM190
%else
tryIP:
    mov ax, [bx]
    and ax, 0xdfdf
    cmp ax, 0x5049
    jne short notIP
    cmp word [bx+2], 0x0a0d
    jne short notIP
    jmp near localIP
notIP:
    jmp near otherText
%endif
%ifdef OPT190F
rbCommand:
    mov ax, [bx]
    and ax, 0xdfdf
    mov dx, [bx+2]
    and dx, 0xdfdf
    ret
%endif
modeLAN:
%ifdef APP170I
%ifdef OPT190F
    call rbCommand
%else
    mov ax, [bx]
    and ax, 0xdfdf
    mov dx, [bx+2]
    and dx, 0xdfdf
%endif
    cmp ax, 0x4944
    jne short dgNotShow
    cmp dx, 0x4741
    jne short dgNotShow
    jmp near dgShow
dgNotShow:
    cmp ax, 0x4344
    jne short dgNotClear
    cmp dx, 0x524c
    jne short dgNotClear
    jmp near dgClear
dgNotClear:
%endif
    ; Do not enter the discarded /WEB area from the smaller profiles.
    cmp byte [lanWeb], 1
    je short modeWeb
    jmp near modeLegacy
modeWeb:
%ifdef APP181
    call skLocal
    jae short skOldCommand
    ret
skOldCommand:
%ifdef APP190
    cmp byte [trMode], 5
    jne short tmCanDemo
    ret
tmCanDemo:
%endif
%endif
%ifdef VIEW150
    ; ECHO STOP>RDPINFO is also available independently of the hotkey.
%ifdef OPT190F
    call rbCommand
    cmp ax, 0x5453
    jne short vwLegacy
    cmp dx, 0x504f
%else
    mov ax, [bx]
    and ax, 0xdfdf
%ifdef FULL155
    mov dx, [bx+2]
    and dx, 0xdfdf
    cmp ax, 0x5453
    jne short vwLegacy
    cmp dx, 0x504f
%else
    cmp ax, 0x5453
    jne short vwLegacy
    mov ax, [bx+2]
    and ax, 0xdfdf
    cmp ax, 0x504f
%endif
%endif
    jne short vwLegacy
%ifdef FULL170
    xor ax, ax
    mov [nbyte], ax
    cmp byte [vwState], 0
%else
    mov word [nbyte], 0
    cmp byte [vwState], 0
%endif
    je short vwStopped
    mov byte [vwStop], 1
vwStopped:
    ret
vwLegacy:
%endif
    jmp near popKeyword
%include "LAN.INC"
; When /WEB is enabled the private stack overlays discarded INIT code.
; Everything below this point is discarded after INIT.
tx:
    db 0
%ifdef POLL170
; PORT.INC is in the boot overlay.
%else
%include "PORT.INC"
%endif
%ifdef APP181
skBoot:
    db 'Serial 1.90F LAB. Dedicated COM+IRQ only. ECHO SCOM>RDPINFO to enable.',13,10,'$'
%ifdef APP190
; INIT-only flag. /SAUTO is an explicit COM+IRQ exclusivity declaration.
skAuto:
    db 0
skBootNotice:
    db 'Serial KVM pending DOS idle. ECHO TSTA>RDPINFO for status.',13,10,'$'
%endif
%endif
startup:
    mov word [attr], 0
    mov byte [es:bx+13], 0
    mov word [es:bx+14], 0
    mov [es:bx+16], cs
    mov si, [es:bx+18]
    mov ax, [es:bx+20]
    or ax, ax
    je short show
    mov es, ax
    mov cx, 128
skipLead:
    mov al, [es:si]
    cmp al, 32
    je short blank
    cmp al, 9
    jne short skipFile
blank:
    inc si
    loop skipLead
    jmp short markLong
skipFile:
    mov al, [es:si]
    cmp al, 32
    jbe short options
    cmp al, 47
    je short options
    inc si
    loop skipFile
markLong:
    call invalid
    jmp short show
options:
    call parse
show:
%ifdef APP190
    call trConfigure
%endif
%ifdef COM190
    ; This smaller binary can never own a packet driver.
    cmp byte [skOnly], 1
    je short packetOptionOK
    call invalid
%else
    call selectPacket
    jae short packetOptionOK
    call invalid
%endif
packetOptionOK:
%ifdef APP181
    cmp byte [skOnly], 1
    jne short skBootNormal
    ; /SCOM is the standalone scheduler. No packet driver is needed.
    cmp byte [lanOwner], 0
    jne short skBadBoot
    cmp byte [lanWeb], 0
    jne short skBadBoot
    cmp byte [wsKeyText], 0
    je short skBadBoot
    cmp byte [forceBios], 0
    jne short skBadBoot
    mov byte [lanWeb], 1
    jmp short validWeb
skBadBoot:
    call invalid
skBootNormal:
%endif
    cmp byte [wsKeyText], 0
    je short checkWeb
    cmp byte [lanWeb], 1
    je short checkWeb
    call invalid
checkWeb:
    cmp byte [lanWeb], 0
    je short validWeb
    cmp byte [lanOwner], 0
    jne short validWeb
    call invalid
validWeb:
%ifdef APP190
    cmp byte [skAuto], 0
    je short skAutoValid
    cmp byte [lanWeb], 1
    jne short skAutoInvalid
    cmp byte [wsKeyText], 0
    je short skAutoInvalid
    cmp byte [forceBios], 0
    je short skAutoValid
skAutoInvalid:
    call invalid
skAutoValid:
%endif
    cmp byte [forceBios], 0
    je short rateOK
    mov byte [serialMode], 152
rateOK:
    call report
    cmp byte [bad], 0
    jne short dontStart
    cmp byte [tx], 1
    je short doStart
dontStart:
    ret
doStart:
    xor ax, ax
    mov al, [selCom]
    and al, 15
    cmp al, [comCount]
    jbe short accepted
    mov al, [enableLog]
    and al, 2
    je short noSerial
    xor ax, ax
    jmp short accepted
noSerial:
    mov dx, unavailable
    jmp near sayTx
accepted:
    mov [uart], ax
    call choosePort
%ifdef APP181
%ifdef APP190
    ; Explicit profiles remain loaded even if no UART is installed.
    ; skTryArm checks the canonical BIOS mapping before any UART access.
    cmp byte [trMode], 0
    jne short skValidPort
%endif
    cmp byte [skOnly], 1
    jne short skValidPort
    cmp word [uart], 1
    jne short skCom2
    cmp word [serialBase], 0x3f8
    je short skValidPort
    jmp short skNoPort
skCom2:
    cmp word [uart], 2
    jne short skNoPort
    cmp word [serialBase], 0x2f8
    je short skValidPort
skNoPort:
    ; No installed device, ISR, or UART access on a rejected mapping.
    mov ah, 9
    mov dx, unavailable
    int 0x21
    ret
skValidPort:
%endif
    cmp byte [pendingKB], 0
    je short haveSize
    mov byte [ram], 48
haveSize:
    call prepare
    mov es, [reqSeg]
    mov bx, [reqOff]
    mov word [attr], 0xc800
    mov [driverSeg], cs
    mov dl, [selCom]
    and dl, 15
    mov [snapCom], dl
    mov dl, [selLpt]
    and dl, 15
    mov [snapLpt], dl
    and byte [enableLog], 1
    mov ax, residentEnd
    cmp byte [pendingKB], 0
    je short tryLog
    mov ax, residentHighEnd
tryLog:
    cmp byte [enableLog], 0
    je short testLan
    mov ax, residentLogEnd
testLan:
%ifdef APP181
    cmp byte [skOnly], 1
    je short skRetain
%endif
    cmp byte [lanOwner], 0
    je short rememberSize
%ifdef RAM140
%ifdef APP181
skRetain:
%endif
    ; On legacy static /WEB the DHCP routines never run. Keep the full
    ; private stack in their place, below the TCP code. Never change the
    ; resident high-water mark reported to DOS into the stack pointer.
    mov ax, pingEnd
    cmp byte [lanWeb], 0
    je short smallNonWeb
%ifdef APP190
    mov ax, kvmRunEnd
%else
    mov ax, tcpStore+1536
%endif
%ifdef APP190
%ifdef COM190
%else
    ; Explicit network profiles retain DHCP across live mode changes.
    cmp byte [skOnly], 1
    je short trShortStack
    cmp byte [trMode], 0
    je short trShortStack
    ; Profile selection only commits values 1..5. No local command or
    ; IOCTL can re-enable legacy TX or change the immutable log flag.
    ; pendingKB can only be set by INIT, never after stack selection.
    cmp byte [enableLog], 0
    jne short smallAppend
    cmp byte [pendingKB], 0
    jne short smallAppend
    mov word [lanStackTop], idleStackTop
    jmp short rememberSize
trShortStack:
%endif
%endif
    cmp byte [leaseState], 0
    jne short smallAppend
    mov word [lanStackTop], leaseEnd
%ifdef APP170F
%ifdef APP190
    jmp short rememberSize
%else
    jmp short smallOverlay
%endif
%else
    jmp short rememberSize
%endif
smallNonWeb:
    cmp byte [leaseState], 0
    je short smallAppend
    mov ax, leaseEnd
smallAppend:
    add ax, 768
    mov [lanStackTop], ax
%ifdef APP170F
%ifdef APP190
    ; The approval workspace already fits inside the text buffer.
%else
    cmp byte [lanWeb], 0
    je short rememberSize
smallOverlay:
    ; A 28-by-6 panel plus shadow has 29*7 cells. Two word arrays and the
    ; 26-byte scheduler context use 838 bytes. Reserve 848 for alignment.
    ; Keep them separate from the receive buffer, TCP store and stack.
    mov [ovWorkspace], ax
    add ax, 848
%endif
%endif
%else
    mov ax, pingEnd
    cmp byte [leaseState], 0
    je short staticMode
    mov ax, leaseEnd
staticMode:
    cmp byte [lanWeb], 0
    je short addStack
    mov ax, tcpStore
    add ax, 1536
addStack:
    add ax, 768
%endif
rememberSize:
    mov [residentCount], ax
    mov [es:bx+14], ax
%ifdef APP190
    call trShow
    cmp byte [trMode], 4
    jae short setIdle
%endif
%ifdef APP181
    cmp byte [skOnly], 0
    je short skReport
%ifdef APP190
    cmp byte [skAuto], 1
    je short setIdle
%endif
    mov dx, skBoot
    mov ah, 9
    int 0x21
    jmp near setIdle
skReport:
%ifdef APP190
    ; Do not run the old synchronous serial report before safe admission.
    cmp byte [trMode], 0
    jne short skReportDone
    cmp byte [skAuto], 1
    je short skReportDone
%endif
%endif
    call serialReport
    cmp word [uart], 0
    je short speedShown
    mov al, [serialMode]
    and al, 1
    mov dx, useAuto
    jne short printMode
    mov dx, useBios
printMode:
    mov ah, 9
    int 0x21
speedShown:
    mov dx, sent
    cmp byte [enableLog], 0
    je short bootStatus
    mov dx, sentLog
bootStatus:
    cmp byte [result], 1
    je short sayTx
    mov dx, timeout
sayTx:
    mov ah, 9
    int 0x21
%ifdef APP190
skReportDone:
%endif
    cmp byte [lanOwner], 0
    je short skipTx
    mov dx, lanOnly
    mov ah, 9
    int 0x21
    call setIdle
skipTx:
    ret

%ifdef POLL170
setIdle:
    call lanSetTimer
    mov ax, 0x3528
    int 0x21
    mov [idleOld], bx
    mov [idleOld+2], es
    mov dx, lanIdle
    mov ax, 0x2528
    int 0x21
%ifdef APP170C
    call ltSetup
%endif
%ifdef APP190
    ; The IRQ vector may still change while DOS loads other drivers.
    ; Never take the serial IRQ during CONFIG.SYS processing.
    cmp byte [skAuto], 1
    jne short skAutoDone
    mov dx, skBootNotice
    mov ah, 9
    int 0x21
    mov byte [skBootWait], 1
skAutoDone:
%endif
    ret
%endif
; Copy the report fields into the frame and replace spaces with zeroes.
prepare:
    mov bx, mapping
    mov di, fields
nextField:
    mov si, [bx]
    add bx, 2
copyField:
    mov al, [di]
    cmp al, 124
    je short separator
    cmp al, 42
    je short checksum
    mov al, [si]
    inc si
    cmp al, 32
    jne short copyByte
    mov al, 48
copyByte:
    mov [di], al
    inc di
    jmp short copyField
separator:
    inc di
    jmp short nextField
checksum:
    mov si, wire
    call frameCRC
    ret

mapping:
    dw dosText,machine,romDate,equipment,ramText,mode,pageText,colsText,disksText
    dw floppies,fpu,keyboard,selCom,selLpt,port1,port2,port3,port4,port5,port6,port7,pkt
forceBios:
    db 0
useAuto:
    db 'UART '
autoSpeed:
    db '9600  ',' 8N1. BIOS fallback 9600.',13,10,'$'
useBios:
    db 'BIOS INT 14h at 9600 8N1.',13,10,'$'
unavailable:
    db 'TX off. COM port not found by BIOS.',13,10,'$'
sent:
    db 'Report sent. ECHO REPORT>RDPINFO',13,10,'$'
sentLog:
    db 'Report sent. RDPINFO logging on. ECHO REPORT>RDPINFO',13,10,'$'
lanOnly:
%ifdef RAM140
%ifdef VIEW150
%ifdef MINRAM
    db 'LAN 1.50 LEAN LAB. ECHO IP>RDPINFO',13,10,'$'
%else
%ifdef FULL151
%ifdef FULL152
%ifdef FULL153
%ifdef FULL154
%ifdef FULL155
%ifdef FULL170
%ifdef POLL170
%ifdef APP170C
    ; The D keyboard maintenance image keeps the C LAN service label.
%ifdef APP170E
%ifdef APP170F
%ifdef APP170G
%ifdef APP170H
%ifdef APP170I
%ifdef APP170J
%ifdef APP181
    db 'LAN 1.90F LAB',13,10,'$'
%else
    db 'LAN 1.70J LAB',13,10,'$'
%endif
%else
    db 'LAN 1.70I LAB',13,10,'$'
%endif
%else
    db 'LAN 1.70H LAB',13,10,'$'
%endif
%else
    db 'LAN 1.70G LAB',13,10,'$'
%endif
%else
    db 'LAN 1.70F LAB',13,10,'$'
%endif
%else
    db 'LAN 1.70E LAB',13,10,'$'
%endif
%else
    db 'LAN 1.70C LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%else
    db 'LAN 1.70B LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%else
    db 'LAN 1.70 LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%else
    db 'LAN 1.55 LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%else
    db 'LAN 1.54 LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%else
    db 'LAN 1.53 LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%else
    db 'LAN 1.52 LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%else
    db 'LAN 1.51 LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%else
    db 'LAN 1.50 LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%endif
%else
%ifdef MINRAM
    db 'LAN 1.40 LEAN LAB. ECHO IP>RDPINFO',13,10,'$'
%else
    db 'LAN 1.40 LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
%endif
%else
    db 'LAN 1.34 LAB. ECHO IP>RDPINFO',13,10,'$'
%endif
timeout:
    db 'TX failed. Retry ECHO REPORT>RDPINFO',13,10,'$'

; ES:SI bounded by CX. Use /COM2 /LPT1 or /COM=2 /LPT=1.
; On the first invalid option neither selection is kept.
; A local 32-hex bearer token. Never included in inventory or IOCTL.
readWebKey:
    cmp byte [wsKeyText], 0
    jne short keyInvalid
    call upper
    cmp al, 69
    jne short keyInvalid
    call upper
    cmp al, 89
    jne short keyInvalid
    call readChar
    cmp al, 61
    jne short keyInvalid
    mov di, wsKeyText
    mov dx, 32
webKeyNext:
    call readChar
    cmp al, 48
    jb short keyInvalid
    cmp al, 57
    jbe short webKeySave
    and al, 0xdf
    cmp al, 65
    jb short keyInvalid
    cmp al, 70
    ja short keyInvalid
webKeySave:
    mov [di], al
    inc di
    dec dx
    jne short webKeyNext
    jmp near parse
keyInvalid:
    jmp near invalid
parse:
    call readChar
    cmp al, 32
    je short parse
    cmp al, 9
    je short parse
    cmp al, 0
    je short endOpts
    cmp al, 13
    je short endOpts
    cmp al, 10
    je short endOpts
    cmp al, 47
    je short readOpt
    jmp near invalid
endOpts:
    ret
readOpt:
%ifdef APP190
    call trRead
    jb short parse
%endif
    call upper
    cmp al, 75
%ifdef OPT190F
    je short readWebKey
%else
    jne short trySpeed
    jmp near readWebKey
trySpeed:
%endif
    cmp al, 66
    jne short tryPacket
    jmp near readBaud
tryPacket:
    cmp al, 80
    jne short tryDynamic
%ifdef COM190
    ; A packet driver option is always rejected in the COM-only image.
    jmp near invalid
%else
    jmp near readPacket
%endif
tryDynamic:
    cmp al, 68
    jne short tryWeb
    jmp near parseDhcp
tryWeb:
    cmp al, 87
    jne short notWeb
    call upper
    cmp al, 69
    jne short snapInvalid
    call upper
    cmp al, 66
    jne short snapInvalid
    mov byte [lanWeb], 1
    jmp near parse
notWeb:
    cmp al, 73
    jne short checkSnap
    jmp near readIP
checkSnap:
    cmp al, 83
    jne short oldSwitch
    call upper
%ifdef APP181
    cmp al, 67
    jne short skNotCOM
    call upper
    cmp al, 79
    jne short snapInvalid
    call upper
    cmp al, 77
    jne short snapInvalid
    mov byte [skOnly], 1
%ifdef OPT190F
    jmp short parsedTx
%else
    mov byte [tx], 1
    jmp near parse
%endif
skNotCOM:
%ifdef APP190
    cmp al, 65
    jne short skNotAuto
    call upper
    cmp al, 85
    jne short snapInvalid
    call upper
    cmp al, 84
    jne short snapInvalid
    call upper
    cmp al, 79
    jne short snapInvalid
    mov byte [skAuto], 1
%ifdef OPT190F
    jmp short parsedTx
%else
    mov byte [tx], 1
    jmp near parse
%endif
skNotAuto:
%endif
%endif
    cmp al, 78
    jne short snapInvalid
    call upper
    cmp al, 65
    jne short snapInvalid
    call upper
    cmp al, 80
    jne short snapInvalid
%ifdef OPT190F
parsedTx:
%endif
    mov byte [tx], 1
    jmp near parse
snapInvalid:
    jmp near invalid
oldSwitch:
    cmp al, 84
    jne short portOption
    call upper
    cmp al, 88
    jne short invalid
%ifdef OPT190F
    jmp short parsedTx
%else
    mov byte [tx], 1
    jmp near parse
%endif
portOption:
    cmp al, 67
    je short comOpt
    cmp al, 76
    jne short invalid
    call upper
    cmp al, 65
    jne short notLan
    call upper
    cmp al, 78
    jne short invalid
    or byte [enableLog], 2
%ifdef OPT190F
    jmp short parsedTx
%else
    mov byte [tx], 1
    jmp near parse
%endif
notLan:
    cmp al, 79
    jne short lptOption
%ifdef MINRAM
    ; Never silently accept an unsupported /LOG request.
    jmp near invalid
%else
    call upper
    cmp al, 71
    jne short invalid
    or byte [enableLog], 1
    jmp near parse
%endif
lptOption:
    cmp al, 80
    jne short invalid
    call upper
    cmp al, 84
    jne short invalid
    mov di, selLpt
    mov dl, 51
    jmp short digit
comOpt:
    call upper
    cmp al, 79
    jne short invalid
    call upper
    cmp al, 77
    jne short invalid
    mov di, selCom
    mov dl, 52
digit:
    call readChar
    cmp al, 61
    jne short gotDigit
    call readChar
gotDigit:
    cmp al, 49
    jb short invalid
    cmp al, dl
    ja short invalid
    mov [di], al
    jmp near parse
invalid:
    mov byte [bad], 1
    mov byte [selCom], 45
    mov byte [selLpt], 45
parsed:
    ret
upper:
    call readChar
    and al, 0xdf
    ret
readChar:
    mov al, 255
    or cx, cx
    je short readEnd
    mov al, [es:si]
    inc si
    dec cx
readEnd:
    ret

%ifdef COM190
%include "TRINIT.INC"
%endif

%ifdef APP170C
; Moved the inventory builder and address parser into the startup RX overlay.
%else
report:
    mov ax, 0x3000
    int 0x21
    mov [dosVersion], ax
    mov bl, ah
    xor ah, ah
    mov di, dosMajor
    call decimal
    mov al, bl
    xor ah, ah
    mov di, dosMinor
    call decimal
    ; Dates, ROM IDs and I/O addresses are absent from the baseline API.
    int 0x12
    cmp ax, 640
    jbe short conventional
    mov byte [pendingKB], 1
    mov byte [ram], 63
    jmp short videoMode
conventional:
    mov di, ram
    call decimal
videoMode:
    mov ah, 15
    int 0x10
    and al, 127
    mov di, mode
    call hexbyte
    mov al, ah
    xor ah, ah
    mov di, cols
    call decimal
    mov al, bh
    xor ah, ah
    mov di, pageNumber
    call decimal
    ; BIOS INT 13h/08h reports the number of hard disk units in DL.
    mov dx, 0x0080
    mov ah, 8
    stc
    int 0x13
    jb short noHardDisk
    cmp dl, 127
    ja short noHardDisk
    mov al, dl
    xor ah, ah
    mov di, disks
    call decimal
noHardDisk:
    int 0x11
    mov [equipmentWord], ax
    mov di, equipment
    call hexword
    mov al, ah
    shr al, 1
    and al, 7
    mov [comCount], al
    mov al, ah
    mov cl, 6
    shr al, cl
    mov [lptCount], al
    mov ax, [equipmentWord]
    and al, 2
    je short noFpu
    mov byte [fpu], 49
noFpu:
    mov ax, [equipmentWord]
    and al, 1
    je short noFloppy
    mov ax, [equipmentWord]
    mov cl, 6
    shr al, cl
    add al, 49
    mov [floppies], al
noFloppy:
    mov ah, 2
    int 0x16
    mov di, keyboard
    call hexbyte
    cmp byte [bad], 0
    jne short output
    mov al, [selCom]
    mov ah, [comCount]
    mov di, comMark
    call checkSelected
    mov al, [selLpt]
    mov ah, [lptCount]
    mov di, lptMark
    call checkSelected
    call packetProbe
    jb short output
    mov al, [pktInt]
    mov di, pkt
    call hexbyte
    mov byte [di], 104
output:
    cmp byte [bad], 0
    je short print
    mov dx, warning
    mov ah, 9
    int 0x21
print:
    mov dx, title
    mov ah, 9
    int 0x21
    ret

; INT 11h advertises counts, not physical addresses.
equipmentWord:
    dw 0
comCount:
    db 0
lptCount:
    db 0
checkSelected:
    and al, 15
    mov byte [di], 43
    cmp al, ah
    jbe short checked
    mov byte [di], 45
checked:
    ret

; Convert to decimal digits. DI points to the last position.
decimal:
    push bx
    push dx
    mov bx, 10
decLoop:
    xor dx, dx
    div bx
    add dl, 48
    mov [di], dl
    dec di
    or ax, ax
    jne short decLoop
    pop dx
    pop bx
    ret
%ifdef INITTXT_OVERLAY
    ; LAN.INC placed these fields in the initial receive buffer.
%else
%include "INITTXT.INC"
%endif
; IP must be four decimal octets with an unicast first byte. The
; service only replies to inbound peers. No routing table is needed.
readIP:
    cmp byte [lanOwner], 0
    jne short ipBad
    call upper
    cmp al, 80
    jne short ipBad
    call readChar
    cmp al, 61
    jne short ipBad
    mov di, lanIP
    mov bp, 4
ipOctet:
    xor bx, bx
    xor dx, dx
ipDigit:
    call readChar
    cmp al, 48
    jb short ipSep
    cmp al, 57
    ja short ipSep
    inc dx
    cmp dx, 3
    ja short ipBad
    sub al, 48
    xor ah, ah
    add bx, bx
    add ax, bx
    add bx, bx
    add bx, bx
    add bx, ax
    cmp bx, 255
    ja short ipBad
    jmp short ipDigit
ipSep:
    or dx, dx
    je short ipBad
    mov [di], bl
    inc di
    dec bp
    je short ipComplete
    cmp al, 46
    je short ipOctet
ipBad:
    jmp near invalid
ipComplete:
    cmp al, 47
    je short ipFinish
    cmp al, 32
    ja short ipBad
ipFinish:
    mov al, [lanIP]
    or al, al
    je short ipBad
    cmp al, 127
    je short ipBad
    cmp al, 224
    jae short ipBad
    mov ax, [lanIP]
    mov [savedIP], ax
    mov ax, [lanIP+2]
    mov [savedIP+2], ax
    inc cx
    dec si
    mov byte [lanOwner], 1
    or byte [enableLog], 2
    mov byte [tx], 1
    jmp near parse
%endif

%ifdef POLL170
    ; setIdle is below the private stack for this build.
%else
setIdle:
    call lanSetTimer
    mov ax, 0x3528
    int 0x21
    mov [idleOld], bx
    mov [idleOld+2], es
    mov dx, lanIdle
    mov ax, 0x2528
    int 0x21
    ret
%endif

parseDhcp:
    cmp byte [lanOwner], 0
    jne short invalidDH
    call upper
    cmp al, 72
    jne short invalidDH
    call upper
    cmp al, 67
    jne short invalidDH
    call upper
    cmp al, 80
    jne short invalidDH
    mov byte [lanOwner], 1
    mov byte [leaseState], 1
    or byte [enableLog], 2
    mov byte [tx], 1
    jmp near parse
invalidDH:
    jmp near invalid

; No arbitrary divisors. Only exact supported decimal rates.
readBaud:
    call upper
    cmp al, 73
    jne short baudA
    call upper
    cmp al, 79
    jne short invalidDH
    call upper
    cmp al, 83
    jne short invalidDH
    mov byte [forceBios], 1
    mov byte [tx], 1
    jmp near parse
baudA:
    cmp al, 65
    jne short invalidDH
    call upper
    cmp al, 85
    jne short baudBad
    call upper
    cmp al, 68
    jne short baudBad
    call readChar
    cmp al, 61
    jne short baudBad
    mov bx, rates
tryRate:
    xor ax, ax
    mov al, [bx]
    or al, al
    je short baudBad
    cmp cx, ax
    jb short baudBad
    mov di, si
    push cx
    push si
    mov cx, ax
    mov si, bx
    add si, 2
    repe cmpsb
    pop si
    pop cx
    je short rateSet
    add bx, ax
    add bx, 2
    jmp short tryRate
rateSet:
    push cx
    push si
    push es
    push ds
    pop es
    mov di, autoSpeed
    mov word [di+4], 0x2020
    mov si, bx
    add si, 2
    mov cx, ax
    rep movsb
    pop es
    pop si
    pop cx
    add si, ax
    sub cx, ax
    mov al, [bx+1]
    add al, al
    or al, 1
    mov [serialMode], al
    mov byte [tx], 1
    jmp near parse
baudBad:
    jmp near invalid
rates:
    db 4,12,'9600',5,6,'19200',5,3,'38400'
    db 5,2,'57600',6,1,'115200',0
%ifdef COM190
%else
readPacket:
    call upper
    cmp al, 75
    jne short baudBad
    call upper
    cmp al, 84
    jne short baudBad
    call readChar
    cmp al, 61
    jne short baudBad
    call readChar
    sub al, 54
    cmp al, 1
    ja short baudBad
    add al, 6
    add al, al
    add al, al
    add al, al
    add al, al
    mov bl, al
    call readChar
    cmp al, 48
    jb short baudBad
    cmp al, 57
    jbe short decimalHex
    and al, 0xdf
    cmp al, 65
    jb short baudBad
    cmp al, 70
    ja short baudBad
    sub al, 7
decimalHex:
    sub al, 48
    or al, bl
    mov [pktInt], al
%ifdef APP190
    mov byte [trPacket], 1
%endif
    call selectPacket
    jb short baudBad
    jmp near parse
%endif

%ifdef COM190
%else
%include "SELPKT.INC"
%endif
%ifdef INITTXT_OVERLAY
%ifdef POLL170
initCodeEnd:
    ; Tail of the private stack has no file contents. DOS INIT still
    ; reserves the full 768 bytes, including the omitted tail (256 in B, 512 in C).
%ifdef APP170C
%ifdef APP170E
%ifdef APP170F
%ifdef APP181
    align 2, db 0
%else
    times 1616-($-tcpStore) db 0
%endif
%else
    times 1600-($-tcpStore) db 0
%endif
%else
    times 1792-($-tcpStore) db 0
%endif
%else
    times 2048-($-tcpStore) db 0
%endif
%else
    ; Earlier profiles keep their entire stack in the loaded image.
    times 2304-($-tcpStore) db 0
%endif
%endif
