; RDPBoOm 1.32 LAB DOS companion. All code runs in one 8086 segment.
; Client of RDPINFO. Only the command tail provided at the DOS prompt
; selects a diagnostic. No serial or network data can select a command.
cpu 8086
bits 16
org 0
    jmp short entry
; An Ethernet driver may fail to release our receive handle. Only on
; that error leave a disabled far entry (2 paragraphs + PSP) behind.
rxPacket:
    cmp byte [cs:orphan], 0
    je short accept
    xor di, di
    mov es, di
    retf
accept:
    jmp near rxActive
orphan:
    db 0
entry:
    mov ax, ds
    push cs
    pop ds
    mov [psp], ax
    cld
    jmp near fullEntry
psp:
    dw 0
fd:
    dw 0
exitCode:
    db 0
cmd:
    db 0
%include "PARENT.INC"
; Mutually exclusive per-command scratch. Local /DEMO, /LAB and /PLAY
; reuse CS:400..2799. The SYS has a separate memory segment.
playArena:
%ifdef APP139
; CS:400..2799 belongs to /DEMO, /LAB and /PLAY only while those
; commands run. Their code cannot call the hardware or transfer tools.
%include "HW.INC"
%include "XFER.INC"
%else
; The foreground packet client and the update verifier are exclusive.
; All 1515 bytes begin at zero, including the 1282 bytes of word arrays.
rx:
rvN:
    times 12 db 0
rxTail:
    times 244 db 0
rvNEnd:
rvBase:
    times 256 db 0
rvValue:
    times 256 db 0
rvValueEnd:
rvTmp:
    times 514 db 0
rvTmpEnd:
    times 233 db 0
xfData:
    times 128 db 0
xfHead:
    db '@XF10|'
xfType:
    db 83
xfNum:
    db '0000:'
    times 263 db 0
xfRx:
    times 12 db 0
xfPayload:
    times 7 db 0
xfRxMin:
; A serial or LAN download is complete before upSigned copies the
; signature. From that point on no transfer can use the receive area.
rsaSignature:
    times 256 db 0
xfRxLimit:
dhPacket:
    db 255,255,255,255,255,255
dhSource:
    times 6 db 0
    db 8,0
dhHeader:
    db 0x45,0,1,72,0,0,0,0,64,17,0,0,0,0,0,0,255,255,255,255
    db 0,68,0,67,1,52,0,0
    db 1,1,6,0
dhXid:
    times 4 db 0
    db 0,0,128,0
    times 16 db 0
dhChaddr:
    times 208 db 0
    db 99,130,83,99
    db 53,1
message:
    db 1
    db 55,4,1,3,6,51
dhSelection:
    times 51 db 0
requestTLV:
    db 50,4
dhRequested:
    times 4 db 0
    db 54,4
dhChosen:
    times 4 db 0
    db 255
%endif
playArenaEnd:
fullEntry:
    call parseTail
    jae short dispatch
    jmp near usage
dispatch:
%ifdef APP139
    ; A process handles only one command. Never reclaim live dialog code.
    mov al, [cmd]
    sub al, 12
    cmp al, 2
    jbe short dispatchReady139
    cmp al, 5
    je short dispatchReady139
    call initWork139
dispatchReady139:
%endif
%ifdef APP139
    mov al, [cmd]
    cmp al, 18
    je short startJob
    cmp al, 17
    jne short otherCommand
    jmp near playCheck
otherCommand:
    cmp al, 15
    jae short dispatchMeasure139
    cmp al, 12
    jb short notDemo
    jmp near demoEntry
notDemo:
    cmp al, 10
    jb short legacyDispatch
dispatchMeasure139:
    jmp near measureCommand
legacyDispatch:
    cmp al, 8
    jb short normalDispatch
    jmp near xferMain
%else
%ifdef APP135
    cmp byte [cmd], 18
    jne short apNotDispatch
    jmp near startJob
apNotDispatch:
%endif
    cmp byte [cmd], 17
    jne short otherCommand
    jmp near playCheck
otherCommand:
    cmp byte [cmd], 15
    jb short checkDemo
    jmp near measureCommand
checkDemo:
    cmp byte [cmd], 12
    jb short notDemo
    jmp near demoEntry
notDemo:
    cmp byte [cmd], 10
    jb short legacyDispatch
    jmp near measureCommand
legacyDispatch:
    cmp byte [cmd], 8
    jb short normalDispatch
    jmp near xferMain
%endif
normalDispatch:
    cmp byte [cmd], 6
    je short startJob
    mov dx, banner
    call say
    cmp byte [cmd], 7
    jne short queryDispatch
    call hwReport
exitLocal:
    mov al, [exitCode]
    mov ah, 0x4c
    int 0x21
queryDispatch:
    cmp byte [cmd], 0
    jne short startJob
    call environment
    call checkEms
    call checkXms
    call checkLink
    mov dx, human
    call say
startJob:
    call openState
    jb short unavailable
%ifdef APP135
    cmp byte [cmd], 18
    jne short apOtherCommand
    call apClient
    jmp near finish
apOtherCommand:
%endif
    mov al, [cmd]
    cmp al, 6
    jne short tryMenu
    call textOnce
    jmp near savedState
tryMenu:
    cmp al, 5
    jne short checkMode
    call localMenu
    jmp near savedState
checkMode:
    or al, al
    jne short withArgs
    call emitMemory
    jmp short serialDone
withArgs:
    cmp al, 1
    jne short network
    call takeSnap
serialDone:
    mov al, [result]
    xor al, 1
    mov [exitCode], al
    jmp short finish
usage:
    mov dx, syntax
    call say
    mov ax, 0x4c02
    int 0x21
unavailable:
    mov dx, missing
    call say
    mov ax, 0x4c01
    int 0x21
network:
    cmp byte [lanOwner], 0
    je short foreground
    mov dx, inUse
    call say
    mov byte [exitCode], 3
    jmp short finish
foreground:
    cmp al, 2
    jne short checkDHCP
    mov byte [fresh], 1
    jmp short execute
checkDHCP:
    cmp al, 4
    jne short execute
    mov byte [modeIP], 68
    mov word [autoPeer], 0
    mov word [autoPeer+2], 0
execute:
    call session
    call showDOS
    mov al, [rc]
    mov [exitCode], al
finish:
    mov bx, [fd]
    mov cx, 77
    mov dx, control
    mov ax, 0x4403
    int 0x21
    jb short stateFailed
    cmp ax, 77
    je short savedState
stateFailed:
    mov byte [exitCode], 1
savedState:
%ifdef APP136
    call acRestore
%endif
    mov bx, [fd]
    mov ah, 0x3e
    int 0x21
    cmp byte [orphan], 0
    jne short keepReject
    mov al, [exitCode]
    mov ah, 0x4c
    int 0x21
keepReject:
    mov es, [psp]
    mov ax, [es:44]
    or ax, ax
    je short rejectOnly
    mov word [es:44], 0
    mov es, ax
    mov ah, 0x49
    int 0x21
rejectOnly:
    mov dx, 18
    mov ax, 0x310c
    int 0x21
%ifdef APP140
syntax:
    db 'RDPCON /MENU /HW /TEXT /SNAP /LAN /NET /DHCP /APPLY /XFER',13,10
    db 'Update    /MAJ or /UPDATE',13,10
    db 'Local     /DEMO /LAB /RAM /PLAY GAME.EXE',13,10
    db 'RAM       /GMON then /GEND',13,10
    db 'Timing    /MARK then /STAT',13,10,'$'
inUse:
    db 'Resident LAN active. Disable /IP /DHCP /WEB to test.',13,10,'$'
%else
syntax:
    db 'RDPCON [/MENU | /HW | /TEXT | /SNAP | /LAN | /NET | /DHCP | /XFER]',13,10
    db 'RDPCON /DEMO  (local prompt)',13,10
    db 'RDPCON /LAB   (offline rehearsal)',13,10
    db 'RDPCON /RAM   (test dialog memory)',13,10
    db 'RDPCON /PLAY GAME.EXE  (local RAM test)',13,10
    db 'RDPCON /GMON  (RAM + timing)  /GEND',13,10
    db 'RDPCON /UPDATE  (alias /MAJ)',13,10
    db 'RDPCON /MARK  (timing)  /STAT',13,10,'$'
inUse:
    db 'Resident LAN active. These tests require /IP /DHCP and /WEB to be off.',13,10,'$'
%endif
openState:
    mov dx, device
    mov ax, 0x3d02
    int 0x21
    jb short noDevice
    mov bx, ax
    mov [fd], ax
    mov ax, 0x4400
    int 0x21
    jb short closeWrong
    and dl, 128
    je short closeWrong
    mov bx, [fd]
%ifdef APP136
acReadAgain:
%endif
    mov ax, 0x4402
    mov dx, control
    mov cx, 77
    int 0x21
%ifdef APP136
    jb short acTry
    cmp ax, 77
    je short acStateOK
acTry:
    cmp byte [cmd], 18
    jne short closeWrong
    cmp byte [acLoan], 0
    jne short closeWrong
    mov dx, acTake
    call acControl
    jb short closeWrong
    inc byte [acLoan]
    mov bx, [fd]
    jmp short acReadAgain
acStateOK:
%else
    jb short closeWrong
    cmp ax, 77
    jne short closeWrong
%endif
%ifdef APP140
    call controlID140
    jne short closeWrong
%else
    cmp word [control], 0x4252
    jne short closeWrong
    cmp word [control+2], 0x3131
    jne short closeWrong
%endif
    cmp word [uart], 4
    ja short closeWrong
allowPort:
    call choosePort
    call selectPacket
    jb short closeWrong
    ret
closeWrong:
%ifdef APP136
    call acRestore
%endif
    mov bx, [fd]
    mov ah, 0x3e
    int 0x21
noDevice:
    stc
    ret
parseTail:
    mov es, ax
    mov si, 0x80
    xor cx, cx
    mov cl, [es:si]
    cmp cl, 126
    jbe short tailValid
    stc
    ret
tailValid:
    inc si
    mov di, arg
    xor dx, dx
skipSpace:
    or cx, cx
    je short tailCheck
    mov al, [es:si]
    inc si
    dec cx
    cmp al, 32
    je short white
    cmp al, 9
    je short white
    cmp dh, 0
    je short singleSwitch
    jmp near playParse
singleSwitch:
    cmp al, 33
    jb short badTail
    cmp dl, 7
    jae short badTail
    cmp al, 97
    jb short saveChar
    cmp al, 122
    ja short badTail
    and al, 0xdf
saveChar:
    mov [di], al
    inc di
    inc dx
    jmp short skipSpace
white:
    or dx, dx
    je short skipSpace
    mov dh, 1
    jmp short skipSpace
tailCheck:
    or dl, dl
    je short parsedTail
    push ds
    pop es
%ifdef APP135
    cmp dl, 6
    jne short apNotOption
    mov si, applyOption
    mov di, arg
    mov cx, 6
    repe cmpsb
    jne short badTail
    mov bl, 18
    jmp short found
apNotOption:
%endif
    ; The original table keeps its five-byte stride. The only longer
    ; switch is an exact, seven-byte alias of the existing local /MAJ.
    cmp dl, 5
    jbe short compactOption
    cmp dl, 7
    jne short badTail
    mov si, updateOption
    mov di, arg
    mov cx, 7
    repe cmpsb
    jne short badTail
    mov bl, 9
    jmp short found
compactOption:
    mov si, options
    mov bx, 1
which:
    mov di, arg
    mov cx, 5
    push si
    repe cmpsb
    pop si
    je short found
    add si, 5
    inc bx
    cmp bx, 16
    jbe short which
badTail:
    stc
    ret
found:
    mov [cmd], bl
parsedTail:
    clc
    ret
arg:
    times 7 db 0
updateOption:
    db '/UPDATE'
%ifdef APP135
applyOption:
    db '/APPLY'
%endif
options:
    db '/SNAP/LAN',0,'/NET',0,'/DHCP/MENU/TEXT/HW',0,0,'/XFER','/MAJ',0
    db '/MARK/STAT/DEMO/LAB',0,'/RAM',0,'/GMON/GEND'
%include "STATE.INC"
%include "MEASURE.INC"
%include "GAME.INC"
%include "PKT.INC"
%include "SELPKT.INC"
%include "LOCAL.INC"
%include "TEXT.INC"
%ifdef APP139
%else
%include "HW.INC"
%include "XFER.INC"
%endif
say:
    mov ah, 9
    int 0x21
    ret
copyField:
    mov al, [si]
    mov [di], al
    inc si
    inc di
    loop copyField
    ret
environment:
    mov ax, 0x160a
    xor cx, cx
    int 0x2f
    or ax, ax
    jne short tryDpmi
    cmp cx, 2
    je short windowsStandard
    cmp cx, 3
    je short windowsEnhanced
tryDpmi:
    mov ax, 0x1687
    int 0x2f
    mov dx, baseDOS
    or ax, ax
    jne short environmentOK
    mov dx, dpmi
    mov byte [modeMsg+3], 49
    jmp short environmentOK
windowsStandard:
    mov dx, standard
    mov byte [modeMsg+3], 50
    jmp short environmentOK
windowsEnhanced:
    mov dx, enhanced
    mov byte [modeMsg+3], 51
environmentOK:
    cld
    call say
    ret

checkLink:
    mov ax, 0x5802
    int 0x21
    jb short endLink
    cmp al, 1
    ja short endLink
    mov di, umb
    call hexbyte
endLink:
    ret
%ifdef APP139
checkEms:
    call hasEms139
    jb short emsEnd
%else
checkEms:
    mov ax, 0x3567
    int 0x21
    mov ax, es
    cmp ax, 0x50
    jb short emsEnd
    cmp ax, 0xf000
    jae short emsEnd
    cmp word [es:10], 0x4d45
    jne short emsEnd
    cmp word [es:12], 0x584d
    jne short emsEnd
    cmp word [es:14], 0x5858
    jne short emsEnd
    cmp word [es:16], 0x3058
    jne short emsEnd
%endif
    mov ah, 0x40
    int 0x67
    or ah, ah
    jne short emsEnd
    mov ah, 0x46
    int 0x67
    or ah, ah
    jne short emsEnd
    mov di, verE
    call hexbyte
    mov ah, 0x42
    int 0x67
    or ah, ah
    jne short emsEnd
    cmp bx, dx
    ja short emsEnd
    mov ax, dx
    mov di, totalE
    call hexword
    mov ax, bx
    mov di, freeE
    call hexword
emsEnd:
    ret

checkXms:
    mov ax, 0x4300
    int 0x2f
    cmp al, 0x80
    jne short xmsEnd
    mov ax, 0x4310
    int 0x2f
    mov ax, es
    or ax, ax
    je short xmsEnd
    cmp ax, 0xffff
    je short xmsEnd
    mov [xmsEntry], bx
    mov [xmsEntry+2], es
    xor ax, ax
    call far [cs:xmsEntry]
    mov di, verX
    call hexword
    xor bx, bx
    mov ah, 8
    call far [cs:xmsEntry]
    cmp ax, dx
    ja short xmsEnd
    or ax, ax
    je short xmsEnd
    mov di, largestX
    call hexword
    mov ax, dx
    mov di, freeX
    call hexword
xmsEnd:
    ret

xmsEntry:
    dw 0,0
banner:
    db 'RDPBoOm8086 1.32 LAB   DOS   Local status',13,10,'$'
%ifdef APP140
baseDOS:
    db 'DOS. No DPMI host.',13,10,'$'
dpmi:
    db 'DOS with DPMI.',13,10,'$'
standard:
    db 'Windows standard mode.',13,10,'$'
enhanced:
    db 'Windows 386 enhanced mode.',13,10,'$'
%else
baseDOS:
    db 'DOS prompt. No DPMI host reported.',13,10,'$'
dpmi:
    db 'DOS prompt. DPMI host detected.',13,10,'$'
standard:
    db 'DOS session under Windows standard mode.',13,10,'$'
enhanced:
    db 'DOS session under Windows 386 enhanced mode.',13,10,'$'
%endif
device:
    db 'RDPINFO',0
modeMsg:
    db 'DMD0',13,10
%ifdef APP140
human:
    db 'Hex. Version 0 = unknown.',13,10
    db 'EMS v'
%else
human:
    db 'Values are hexadecimal. A version of zero means unreported.',13,10
    db 'EMS v'
%endif
verE:
    db '00  Total 16 KB pages '
totalE:
    db '0000  Free '
freeE:
    db '0000',13,10,'XMS v'
verX:
    db '0000  Free KB '
freeX:
    db '0000  Largest block in KB '
largestX:
    db '0000',13,10,'UMB link '
umb:
    db 'FF  (01 on / 00 off / FF unknown)',13,10,'$'
%ifdef APP140
missing:
    db 'No RDPINFO. Check CONFIG.SYS and driver version.',13,10,'$'

%else
missing:
    db 'RDPINFO unavailable. Check CONFIG.SYS and the driver version.',13,10,'$'

%endif
emitMemory:
    mov si, modeList
    mov al, [modeMsg+3]
    sub al, 48
    xor ah, ah
    add si, ax
    mov al, [si]
    mov [modeVal], al
    add word [modeCount], 1
    mov ax, [modeCount]
    mov di, modeNum
    call hexword
    mov si, modeWire
    mov di, modeCRC
    call transmitInfo
    cmp byte [result], 1
    jne short memDone
    mov si, verE
    mov di, memoryFields
    mov cx, 2
    call copyField
    inc di
    mov si, totalE
    call copyFour
    mov si, freeE
    call copyFour
    mov si, verX
    call copyFour
    mov si, freeX
    call copyFour
    mov si, largestX
    call copyFour
    mov si, umb
    mov cx, 2
    call copyField
    mov si, memoryWire
    call transmitInfo
memDone:
    ret
copyFour:
    mov cx, 4
    call copyField
    inc di
    ret
transmitInfo:
%ifdef APP140
    call finishFrame140
%else
    mov [sendFrom], si
    call frameCRC
    mov word [di], 0x0a0d
    add di, 2
    mov [sendTo], di
%endif
    call sendFrame
    mov al, 1
    ret
modeList:
    db 'DPTV'
modeWire:
    db '@RM04|'
modeNum:
    db '0000|'
modeVal:
    db 'U'
modeCRC:
    times 7 db 0
memoryWire:
    db '@RE04|'
memoryFields:
    db '00|0000|0000|0000|0000|0000|FF'
    times 7 db 0
%include "PORT.INC"
%include "SERIAL.INC"
result:
    db 0
readProfile:
    db 0
sendFrom:
    dw 0
sendTo:
    dw 0
sendFrame:
    mov byte [result], 0
    call serialOpen
    jb short serialDoneHere
    cmp byte [readProfile], 0
    je short biosFrame
    ; Drop stale replies before issuing the next numbered request.
    mov cx, 300
biosDrain:
    call serialStatus
    and ah, 1
    je short biosFrame
    call serialInput
    cmp ah, 0x80
    jae short serialDoneHere
    loop biosDrain
    jmp short serialDoneHere
biosFrame:
    mov si, [sendFrom]
    mov di, [sendTo]
    call serialWrite
    jb short serialDoneHere
    mov byte [result], 1
    cmp byte [readProfile], 2
    jne short ordinaryReply
    call xfReceive
    jmp short serialDoneHere
ordinaryReply:
    cmp byte [readProfile], 1
    jne short serialDoneHere
    call profileRX
serialDoneHere:
    jmp near serialClose

serialStatus:
    mov dx, [serialAddr]
    or dx, dx
    je short biosStatus
    add dx, 5
    in al, dx
    mov ah, al
    ret
biosStatus:
    mov dx, [uart]
    dec dx
    mov ah, 3
    int 0x14
    ret
serialInput:
    mov dx, [serialAddr]
    or dx, dx
    je short inputAPI
    in al, dx
    xor ah, ah
    ret
inputAPI:
    mov dx, [uart]
    dec dx
    mov ah, 2
    int 0x14
    ret

; Foreground only. DOS Get Time returns DH seconds, DL hundredths.
; Use time within the current minute with explicit wrap, leaving the
; BIOS midnight flag to the operating system. AH=2Ch preserves SI/DI.
dosClock:
    push bx
    push cx
    push dx
    mov ah, 0x2c
    int 0x21
    xor ax, ax
    mov al, dh
    mov bx, ax
    mov cl, 6
    shl ax, cl
    mov cl, 5
    shl bx, cl
    add ax, bx
    mov bl, dh
    xor bh, bh
    shl bx, 1
    shl bx, 1
    add ax, bx
    xor dh, dh
    add ax, dx
    pop dx
    pop cx
    pop bx
    ret
dosElapsed:
    call dosClock
    sub ax, [startTick]
    jae short timeOK
    add ax, 6000
timeOK:
    ret

; UART or BIOS status (03h) and receive (02h). We wait for the next byte,
; never for an unbounded stream. Stop after three seconds idle or if
; DOS reports a frozen clock. AH=1 timeout, AH=2 line error.
biosRead:
    mov dx, [serialAddr]
    or dx, dx
    je short apiRead
    ; Tight UART path. Most characters arrive before the first clock
    ; check. Never query DOS in the inner data-ready loop.
    add dx, 5
    mov cx, 256
fastWait:
    in al, dx
    mov ah, al
    and al, 0x1e
    jne short biosReadError
    and ah, 1
    jne short fastByte
    loop fastWait
    mov bx, 0
    jmp short slowWait
fastByte:
    sub dx, 5
    in al, dx
    jmp short gotSerial
apiRead:
    mov bx, 0
slowWait:
    mov word [rxBudget], 512
biosReadWait:
    call serialStatus
    mov al, ah
    and al, 0x9e
    jne short biosReadError
    and ah, 1
    jne short biosReadByte
    or bx, bx
    jne short biosPoll
    call dosClock
    mov [startTick], ax
biosPoll:
    inc bx
    or bl, bl
    jne short biosReadWait
    call dosElapsed
    cmp ax, 300
    jae short biosTimeout
    sub word [rxBudget], 1
    je short biosTimeout
    mov bx, 256
    jmp short biosReadWait
biosReadByte:
    call serialInput
    and ah, 0x9e
    jne short biosReadError
gotSerial:
    add word [gotBytes], 1
    adc word [gotBytes+2], 0
    clc
    ret
biosTimeout:
    mov ah, 1
    stc
    ret
biosReadError:
    mov ah, 2
    stc
    ret
rxBudget:
    dw 0
frameCRC:
    mov bx, 0xffff
crcNext:
    mov al, [si]
    xor bl, al
    mov cx, 8
crcBit:
    shr bx, 1
    jae short crcNoPoly
    xor bx, 0xa001
crcNoPoly:
    loop crcBit
    inc si
    cmp si, di
    jb short crcNext
    mov byte [di], 42
    inc di
    mov al, bh
    call hexbyte
    mov al, bl
    call hexbyte
    ret

hexbyte:
    push ax
    shr al, 1
    shr al, 1
    shr al, 1
    shr al, 1
    call nibble
    pop ax
    and al, 15
nibble:
    cmp al, 10
    jb short number
    add al, 7
number:
    add al, 48
    mov [di], al
    inc di
    ret

sequence:
    dw 0
nbyte:
    dw 0
%ifdef APP139
%else
plain:
    times 64 db 0
%endif
takeSnap:
    add word [snapID], 1
    mov ax, [snapID]
    mov di, frameID
    call snapWord
    mov word [sequence], 0
    call snapHeader
    ; No documented DOS API enumerates the MCB arena. The zero count
    ; and status 0 explicitly mean unavailable in a snapshot.
    mov word [nbyte], 64
    call emitSnap
    cmp byte [result], 1
    jne short stopSnap
    mov word [ivtIndex], 0
nextGroup:
    ; DOS Get Interrupt Vector, never read the real-mode IVT.
    mov si, [ivtIndex]
    mov di, plain
    mov cx, 16
readVector:
    mov ax, si
    mov ah, 0x35
    int 0x21
    mov [di], bx
    mov [di+2], es
    inc si
    add di, 4
    loop readVector
    mov [ivtIndex], si
    mov word [nbyte], 64
    call emitSnap
    cmp byte [result], 1
    jne short stopSnap
    cmp word [ivtIndex], 256
    jb short nextGroup
    call emitSnap
stopSnap:
    ret
%ifdef APP139
%else
snapWord:
    push ax
    mov al, ah
    call hexbyte
    pop ax
    call hexbyte
    ret
%endif
emitSnap:
    mov di, frameIndex
    mov ax, [sequence]
    call snapWord
    mov di, frameBody
    mov si, plain
    mov cx, [nbyte]
%ifdef APP139
    jcxz short finishFrame
    call hexSpan
finishFrame:
    mov si, frameHead
    call transmitInfo
%else
    or cx, cx
    je short finishFrame
putPair:
    lodsb
    call hexbyte
    loop putPair
finishFrame:
    mov si, frameHead
    call frameCRC
    mov word [di], 0x0a0d
    add di, 2
    mov word [sendFrom], frameHead
    mov [sendTo], di
    call sendFrame
%endif
    add word [sequence], 1
    mov word [nbyte], 0
    ret

; Only listed BIOS fields. No keyboard buffer, command line, free
; memory contents, device FIFO or environment strings are included.
snapHeader:
    push ds
    pop es
    xor al, al
    mov di, plain
    mov cx, 64
    rep stosb
    mov word [plain], 0x4252
    mov word [plain+2], 0x3430
    mov ax, [dosVersion]
    mov [plain+4], ax
    call classifyCPU
    mov [plain+6], al
    ; CPU family only. Leave unavailable hardware fields clear,
    ; including the PIC and physical addresses.
    int 0x12
    mov [plain+8], ax
    int 0x11
    mov [plain+10], ax
    mov ah, 15
    int 0x10
    and al, 127
    mov [plain+12], al
    mov [plain+13], bh
    mov [plain+14], ah
    mov ah, 3
    int 0x10
    mov [plain+56], dx
    mov dx, 0x80
    mov ah, 8
    stc
    int 0x13
    jb short noHD
    cmp dl, 127
    ja short noHD
    mov [plain+16], dl
noHD:
    mov ax, [driverSeg]
    mov [plain+36], ax
    mov ax, [residentCount]
    mov [plain+38], ax
    mov ax, [sentBytes]
    mov [plain+44], ax
    mov ax, [sentBytes+2]
    mov [plain+46], ax
    mov ax, [gotBytes]
    mov [plain+48], ax
    mov ax, [gotBytes+2]
    mov [plain+50], ax
    mov ax, [pktSent]
    mov [plain+52], ax
    mov ax, [pktGot]
    mov [plain+54], ax
    mov al, [snapCom]
    mov [plain+60], al
    mov al, [snapLpt]
    mov [plain+61], al
    call snapServices
    ret

; Intel AP-485 real-mode FLAGS test. Restore all original flags,
; including IF. Class test only, no attempt to identify the CPU model.
classifyCPU:
    pushf
    cli
    pushf
    pop ax
    and ax, 0x0fff
    push ax
    popf
    pushf
    pop dx
    and dx, 0xf000
    cmp dx, 0xf000
    je short isXT
    or ax, 0x7000
    push ax
    popf
    pushf
    pop dx
    and dx, 0x7000
    mov al, 2
    je short gotClass
    mov al, 3
    jmp short gotClass
isXT:
    mov al, 1
gotClass:
    popf
    ret

snapServices:
    ; The EMS device name at offset 0Ah is part of its documented API.
%ifdef APP139
    call hasEms139
    jb short noEms
%else
    mov ax, 0x3567
    int 0x21
    mov ax, es
    cmp ax, 0x50
    jb short noEms
    cmp ax, 0xf000
    jae short noEms
    cmp word [es:10], 0x4d45
    jne short noEms
    cmp word [es:12], 0x584d
    jne short noEms
    cmp word [es:14], 0x5858
    jne short noEms
    cmp word [es:16], 0x3058
    jne short noEms
%endif
    mov byte [plain+62], 1
noEms:
    mov ax, 0x4300
    int 0x2f
    cmp al, 0x80
    jne short scanPkt
    mov byte [plain+63], 1
scanPkt:
    call packetProbe
    jb short noPkt
    mov al, [pktInt]
    mov [plain+43], al
noPkt:
    push ds
    pop es
    cld
    ret
ivtIndex:
    dw 0
%ifdef APP139
%else
frameHead:
    db '@RS04|'
frameID:
    db '0000|'
frameIndex:
    db '0000|'
frameBody:
    times 135 db 0
%endif
%ifdef APP139
session:
    call beginProfile139
    cmp byte [fresh], 0
    je short trySaved
    call requestProfile139
    jne short answer
%else
session:
    push ds
    pop es
    mov di, myMAC
    xor al, al
    mov cx, 12
    rep stosb
    mov ax, [txn]
    inc ax
    mov [txn], ax
    mov di, questionId
    call hexword
    mov di, answerId
    mov ax, [txn]
    call hexword
    cmp byte [fresh], 0
    je short trySaved
    mov si, question
    mov di, questionCRC
    call frameCRC
    mov byte [rc], 1
    mov word [sendFrom], question
    mov word [sendTo], questionEnd
    mov byte [readProfile], 1
    call sendFrame
    mov byte [readProfile], 0
    cmp byte [rc], 0
    jne short answer
    call acceptProfile
    cmp byte [rc], 0
    jne short answer
%endif
trySaved:
    mov byte [rc], 13
    cmp byte [modeIP], 68
    jne short useStatic
    mov di, savedIP
    xor al, al
    mov cx, 32
    rep stosb
    jmp short runDriver
useStatic:
    cmp byte [savedIP], 0
    je short answer
runDriver:
    call doPacket
answer:
    push ds
    pop es
    mov al, [rc]
    mov di, answerRC
    call hexbyte
    mov si, myMAC
    mov di, answerMac
    mov cx, 6
    call hexSpan
    inc di
    mov cx, 6
    call hexSpan
    inc di
    mov si, savedIP
    mov cx, 16
    call hexSpan
    inc di
    mov al, [modeIP]
    stosb
    inc di
    mov cx, 8
    call hexSpan
    inc di
    mov cx, 4
    call hexSpan
    inc di
    mov cx, 4
    call hexSpan
    mov si, answerWire
    call frameCRC
    mov word [sendFrom], answerWire
    mov word [sendTo], answerEnd
    call sendFrame
    ret
hexSpan:
    lodsb
    call hexbyte
    loop hexSpan
    ret
%ifdef APP139
snapWord:
%endif
hexword:
    push ax
    mov al, ah
    call hexbyte
    pop ax
    call hexbyte
    ret

; One fixed 66-byte profile via the selected serial transport.
profileRX:
    mov di, incoming
readLoop:
    call biosRead
    jb short rxProblem
    mov [di], al
    inc di
    cmp di, incomingEnd
    jb short readLoop
    mov byte [rc], 0
    ret
rxProblem:
    mov [rc], ah
    ret

; @IP03 or @DH03, request number, 6 hex IPv4 fields, CRC, CR LF.
; Compare CRC and request ID before decoding. No partial update of live IP.
acceptProfile:
    push ds
    pop es
    mov byte [rc], 2
    cmp word [incoming+64], 0x0a0d
    je short checkSep
    ret
checkSep:
    cmp byte [incoming+10], 124
    jne short rejectFrame
    mov byte [newMode], 83
    mov si, incoming
    mov di, ipTag
    mov cx, 6
    repe cmpsb
    je short idCheck
    mov byte [newMode], 68
    mov si, incoming
    mov di, dhTag
    mov cx, 6
    repe cmpsb
    jne short rejectFrame
idCheck:
    mov di, questionId
    mov cx, 4
    repe cmpsb
    jne short rejectFrame
    mov si, incoming
    mov di, rxCRC
    mov ax, [di]
    mov [scratchCRC], ax
    mov ax, [di+2]
    mov [scratchCRC+2], ax
    mov al, [di+4]
    mov [scratchCRC+4], al
    call frameCRC
    mov si, scratchCRC
    mov di, rxCRC
    mov cx, 5
    repe cmpsb
    jne short rejectFrame
    mov si, encodedIP
    mov di, candidate
    mov cx, 24
%ifdef APP139
    call xfUnpack
    jb short rejectFrame
%else
unpackPair:
    call fromHex
    jb short rejectFrame
    add al, al
    add al, al
    add al, al
    add al, al
    mov ah, al
    call fromHex
    jb short rejectFrame
    or al, ah
    stosb
    loop unpackPair
%endif
    call selectIP
rejectFrame:
    ret
fromHex:
    lodsb
    sub al, 48
    jb short badHex
    cmp al, 9
    jbe short hexOK
    sub al, 7
    cmp al, 10
    jb short badHex
    cmp al, 15
    ja short badHex
hexOK:
    clc
    ret
badHex:
    stc
    ret

selectIP:
    cmp byte [newMode], 68
    jne short staticIP
    mov si, peerCandidate
    call optionalIP
    jb short invalidSettings
    mov si, peerCandidate
    mov di, autoPeer
    call copy4
    mov byte [modeIP], 68
    mov byte [rc], 0
    ret
staticIP:
    call checkProfile
    cmp byte [rc], 0
    jne short settingDone
    mov byte [modeIP], 83
    mov di, serverIP
    mov cx, 8
    xor al, al
    rep stosb
settingDone:
    ret
invalidSettings:
    mov byte [rc], 3
    ret
optionalIP:
    mov ax, [si]
    or ax, [si+2]
    je short allowedIP
    mov al, [si]
    or al, al
    je short refusedIP
    cmp al, 127
    je short refusedIP
    cmp al, 224
    jae short refusedIP
allowedIP:
    clc
    ret
refusedIP:
    stc
    ret
; Contiguous /8 through /30. A routed peer requires an on-link router.
checkProfile:
    mov byte [rc], 3
    mov si, maskCandidate
    mov cx, 4
    xor bx, bx
maskOctet:
    lodsb
    mov dl, 8
maskBit:
    add al, al
    jae short hostBit
    or bh, bh
    jne short invalidIP
    add bl, 1
    jmp short afterBit
hostBit:
    mov bh, 1
afterBit:
    sub dl, 1
    jne short maskBit
    loop maskOctet
    cmp bl, 8
    jb short invalidIP
    cmp bl, 30
    ja short invalidIP
    mov si, candidate
    call validHost
    jb short invalidIP
    mov si, dnsCandidate
    call optionalIP
    jb short invalidIP
    add si, 4
    call optionalIP
    jb short invalidIP
    call route
    jb short invalidIP
validIP:
    mov si, candidate
    mov di, savedIP
    mov cx, 24
    rep movsb
    mov byte [rc], 0
invalidIP:
    ret
route:
    mov ax, [gwCandidate]
    or ax, [gwCandidate+2]
    je short noGateway
    mov si, gwCandidate
    call otherHost
    jb short routeError
    mov ax, [peerCandidate]
    or ax, [peerCandidate+2]
    jne short noGateway
    mov si, gwCandidate
    mov di, peerCandidate
    call copy4
noGateway:
    mov si, peerCandidate
    call optionalIP
    jb short routeError
    cmp byte [peerCandidate], 0
    jne short routePeer
    cmp byte [newMode], 68
    jne short routeError
    clc
    ret
routePeer:
    mov di, candidate
    mov bx, maskCandidate
    mov cx, 4
routeByte:
    lodsb
    xor al, [di]
    and al, [bx]
    jne short viaRouter
    inc di
    inc bx
    loop routeByte
    mov si, peerCandidate
    call otherHost
    jb short routeError
    mov si, peerCandidate
    jmp short nextHopOK
viaRouter:
    cmp byte [gwCandidate], 0
    je short routeError
    mov si, gwCandidate
nextHopOK:
    mov di, hopIP
    call copy4
    clc
    ret
routeError:
    stc
    ret
otherHost:
    push si
    mov di, candidate
    mov cx, 4
    repe cmpsb
    pop si
    je short badHost
validHost:
    mov al, [si]
    or al, al
    je short badHost
    cmp al, 127
    je short badHost
    cmp al, 224
    jae short badHost
    mov di, candidate
    mov bx, maskCandidate
    mov cx, 4
    xor dx, dx
hostOctet:
    lodsb
    mov ah, al
    xor ah, [di]
    and ah, [bx]
    jne short badHost
    mov ah, [bx]
    xor ah, 255
    and al, ah
    or dl, al
    xor al, ah
    or dh, al
    inc di
    inc bx
    loop hostOctet
    or dl, dl
    je short badHost
    or dh, dh
    je short badHost
    clc
    ret
badHost:
    stc
    ret

; Fixed-size, CRC-protected protocol. MAC buffers are adjacent by design.
question:
    db '@RQ03|'
questionId:
    db '0000'
questionCRC:
    db '*0000',13,10
questionEnd:
ipTag:
    db '@IP03|'
dhTag:
    db '@DH03|'
%ifdef APP139
%else
incoming:
    times 11 db 0
encodedIP:
    times 48 db 0
rxCRC:
    times 7 db 0
incomingEnd:
scratchCRC:
    times 5 db 0
%endif
%ifdef APP140
; This reply occupies 116 dead parser bytes. It is disjoint from
; command-specific VBE uses of the same parser memory.
answerWire equ parseTail
answerId equ answerWire+6
answerRC equ answerWire+11
answerMac equ answerWire+14
answerEnd equ answerWire+116
answerPrefix140:
    db '@RN03|0000|00|'
%else
answerWire:
    db '@RN03|'
answerId:
    db '0000|'
answerRC:
    db '00|'
answerMac:
    db '000000000000|000000000000|00000000000000000000000000000000|S|'
    db '0000000000000000|00000000|00000000*0000',13,10
answerEnd:
%endif
fresh:
    db 0
rc:
    db 0
%ifdef APP139
%else
myMAC:
    times 6 db 0
peerMAC:
    times 6 db 0
candidate:
    times 4 db 0
maskCandidate:
    times 4 db 0
gwCandidate:
    times 4 db 0
peerCandidate:
    times 4 db 0
dnsCandidate:
    times 8 db 0
%endif
newMode:
    db 83

; A DOS AH=35h query before each local Packet Driver operation.
doPacket:
    mov byte [rc], 4
    call packetProbe
    jb short skipPacket
    push ds
    pop es
    call startTests
skipPacket:
    ret
startTests:
    cmp byte [modeIP], 68
    jne short linkTest
    call dhcpTest
    cmp byte [rc], 0
    jne short skipPacket
    cmp byte [peerIP], 0
    jne short linkTest
    mov byte [rc], 21
    ret
linkTest:
    call arpTest
    cmp byte [rc], 0
    jne short skipPacket
    call pingTest
    ret

; Packet Driver class 1, any type, interface 0. Request exactly ONE
; EtherType at a time. Do not reset a card or change its receive mode.
bindType:
    push ds
    pop es
    mov byte [slot], 0
    mov di, rxPacket
    mov ax, 0x0201
    mov bx, 0xffff
    mov cx, 2
    xor dx, dx
    call pktCall
    jb short failBind
    mov [handle], ax
    clc
failBind:
    ret
pktCall:
    push ds
    push es
    call word [cs:packetEntry]
    pop es
    pop ds
    cld
    ret
release:
    mov byte [slot], 3
    mov bx, [handle]
    mov ax, 0x0300
    call pktCall
    jae short doneRelease
    mov byte [orphan], 1
    mov byte [rc], 12
doneRelease:
    ret
arpTest:
    mov byte [rc], 5
    mov si, arpType
%ifdef APP140
    call bindMAC140
    jb short doneArp
%else
    call bindType
    jb short doneArp
    mov byte [rc], 6
    mov bx, [handle]
    mov ax, 0x0600
    mov cx, 6
    mov di, myMAC
    call pktCall
    jb short stopArp
    cmp cx, 6
    jne short stopArp
    mov si, myMAC
    call unicast
    je short stopArp
%endif
    mov si, myMAC
    mov di, arpSource
    call copy6
    mov si, myMAC
    mov di, arpSender
    call copy6
    mov si, savedIP
    call copy4
    mov si, hopIP
    mov di, arpTarget
    call copy4
    mov si, arp
    mov byte [rc], 7
    call transmit
stopArp:
    call release
doneArp:
    ret
pingTest:
    mov byte [rc], 9
    mov si, ipType
    call bindType
    jb short donePing
    mov di, ping
    mov si, peerMAC
    call copy6
    mov si, myMAC
    call copy6
    mov si, savedIP
    mov di, ipHeader
    add di, 12
    call copy4
    mov si, peerIP
    call copy4
    mov ax, [txn]
    mov [echo+6], ax
    mov [ipHeader+4], ax
    mov word [echo+2], 0
    mov word [ipHeader+10], 0
    mov si, ipHeader
    mov cx, 10
    call checksum16
    mov [ipHeader+10], bx
    mov si, echo
    mov cx, 13
    call checksum16
    mov [echo+2], bx
    mov byte [rc], 10
    mov si, ping
    call transmit
    call release
donePing:
    ret
copy6:
    mov cx, 6
    rep movsb
    ret
copy4:
    mov cx, 4
    rep movsb
    ret
unicast:
    mov al, [si]
    and al, 1
    jne short groupMac
    mov ax, [si]
    or ax, [si+2]
    or ax, [si+4]
    ret
groupMac:
    xor ax, ax
    ret
; Sum in machine byte order, so no byte swap is necessary when storing.
checksum16:
    xor bx, bx
sumEach:
    lodsw
    add bx, ax
    adc bx, 0
    loop sumEach
    xor bx, 0xffff
    ret
transmit:
    mov cx, 60
transmitSize:
    mov ax, 0x0400
    call pktCall
    jb short txFinished
    add word [pktSent], 1
    add byte [rc], 1
    call dosClock
    mov [startTick], ax
    push ds
    pop es
    mov word [pollHigh], 9
    mov word [pollLow], 0
checkSlot:
    cmp byte [slot], 2
    jne short clockCheck
    call matchFrame
    cmp byte [rc], 0
    je short txFinished
    mov byte [slot], 0
clockCheck:
    cmp byte [pollLow], 0
    jne short nextPoll
    call dosElapsed
    cmp ax, [timeLimit]
    jae short txFinished
nextPoll:
    sub word [pollLow], 1
    jne short checkSlot
    sub word [pollHigh], 1
    jne short checkSlot
txFinished:
    ret

; Packet driver two-stage callback. No DOS, BIOS or serial calls here.
; Never lend the same buffer twice. No unsolicited frame is forwarded.
rxActive:
    or ax, ax
    jne short completeRx
    cmp byte [cs:slot], 0
    jne short noBuffer
    cmp cx, 42
    jb short noBuffer
    cmp cx, 1514
    ja short noBuffer
    mov byte [cs:slot], 1
    mov [cs:rxSize], cx
    push cs
    pop es
    mov di, rx
    retf
noBuffer:
    xor di, di
    mov es, di
    retf
completeRx:
    cmp ax, 1
    jne short finishRx
    cmp byte [cs:slot], 1
    jne short finishRx
    add word [cs:pktGot], 1
    mov byte [cs:slot], 2
finishRx:
    retf
matchFrame:
    cmp byte [dhPhase], 0
    je short lanFrame
    call dhFrame
    ret
lanFrame:
    mov si, rx
    mov di, myMAC
    call eq6
    jne short dropFrame
    cmp byte [rc], 8
    jne short matchPing
    ; Ethernet, IPv4, SHA/SPA lengths, ARP reply
    mov si, rxTail
    mov di, arpReplyType
    mov cx, 10
    repe cmpsb
    jne short dropFrame
    mov si, rx
    add si, 6
    call unicast
    je short dropFrame
    mov di, rx
    add di, 22
    call eq6
    jne short dropFrame
    mov si, hopIP
    call eq4
    jne short dropFrame
    mov si, myMAC
    call eq6
    jne short dropFrame
    mov si, savedIP
    call eq4
    jne short dropFrame
    mov di, peerMAC
    mov si, rx
    add si, 6
    call copy6
gotReply:
    mov byte [rc], 0
dropFrame:
    ret
eq6:
    mov cx, 6
    repe cmpsb
    ret
eq4:
    mov cx, 4
    repe cmpsb
    ret
matchPing:
    cmp word [rxSize], 60
    jb short dropFrame
    mov di, peerMAC
    call eq6
    jne short dropFrame
    cmp word [rx+12], 0x0008
    jne short dropFrame
    cmp byte [rx+14], 0x45
    jne short dropFrame
    cmp word [rx+16], 0x2e00
    jne short dropFrame
    mov ax, [rx+20]
    and ax, 0xffbf
    jne short dropFrame
    cmp byte [rx+23], 1
    jne short dropFrame
    cmp word [rx+34], 0
    jne short dropFrame
    mov si, rx
    add si, 26
    mov di, peerIP
    call eq4
    jne short pingDone
    mov di, savedIP
    call eq4
    jne short pingDone
    mov si, rx
    add si, 14
    mov cx, 10
    call checksum16
    or bx, bx
    jne short pingDone
    mov cx, 13
    call checksum16
    or bx, bx
    jne short pingDone
    mov si, rx
    add si, 38
    mov di, echo
    add di, 4
    mov cx, 22
    repe cmpsb
    jne short pingDone
    mov byte [rc], 0
pingDone:
    ret

handle:
    dw 0
startTick:
    dw 0
pollLow:
    dw 0
pollHigh:
    dw 0
slot:
    db 3
rxSize:
    dw 0
arpReplyType:
    db 8,6,0,1,8,0,6,4,0,2
%ifdef APP139
%else
arp:
    db 255,255,255,255,255,255
arpSource:
    times 6 db 0
arpType:
    db 8,6,0,1,8,0,6,4,0,1
arpSender:
    times 16 db 0
arpTarget:
    times 22 db 0
ping:
    times 12 db 0
ipType:
    db 8,0
ipHeader:
    db 0x45,0,0,46,0,0,0,0,64,1
    times 10 db 0
echo:
    db 8,0,0,0,0x52,0x42,0,0
    db 'RDPBoOm8086 LAN 03'
%endif
timeLimit:
    dw 200
dhPhase:
    db 0
; DHCPv4, one diagnostic acquisition per local LAN/NET request.
; The lease is never reused for later tests. It belongs to this driver.
dhcpTest:
    mov byte [rc], 14
    mov si, ipType
%ifdef APP140
    call bindMAC140
    jb short dhReturn
%else
    call bindType
    jb short dhReturn
    mov byte [rc], 6
    mov bx, [handle]
    mov ax, 0x0600
    mov cx, 6
    mov di, myMAC
    call pktCall
    jb short endDhcp
    cmp cx, 6
    jne short endDhcp
    mov si, myMAC
    call unicast
    je short endDhcp
%endif
    call makeDiscovery
    mov byte [dhPhase], 2
    mov word [timeLimit], 500
    mov byte [rc], 15
    call sendDhcp
    cmp byte [rc], 0
    jne short endDhcp
    mov byte [dhPhase], 5
    mov byte [slot], 0
    mov byte [message], 3
    mov di, dhSelection
    mov si, requestTLV
    mov cx, 13
    rep movsb
    mov byte [rc], 17
    call sendDhcp
    cmp byte [rc], 0
    jne short endDhcp
    mov al, [dhResult]
    mov [rc], al
endDhcp:
    mov byte [dhPhase], 0
    mov word [timeLimit], 200
    call release
dhReturn:
    ret
makeDiscovery:
    mov si, myMAC
    mov di, dhSource
    call copy6
    mov si, myMAC
    mov di, dhChaddr
    call copy6
    mov byte [message], 1
    xor al, al
    mov di, dhSelection
    mov cx, 13
    rep stosb
    mov byte [dhSelection], 255
    xor ax, ax
    mov [dhRequested], ax
    mov [dhRequested+2], ax
    mov [dhChosen], ax
    mov [dhChosen+2], ax
    call dosClock
    xor ax, [myMAC+4]
    mov [dhXid], ax
    mov ax, [myMAC]
    xor ax, [txn]
    xor ax, [myMAC+2]
    mov [dhXid+2], ax
    push ds
    pop es
    mov word [dhHeader+10], 0
    mov si, dhHeader
    mov cx, 10
    call checksum16
    mov [dhHeader+10], bx
    ret
sendDhcp:
    mov si, dhPacket
    mov cx, 342
    call transmitSize
    ret

; Accept BOOTREPLY from UDP 67 to 68 with our transaction, address,
; Ethernet type, cookie and lengths. Ignore fragments and IP options.
dhFrame:
    call dhEnvelope
    jb short skipDh
    call dhOptions
    jb short skipDh
    mov si, tempServer
    call optionalIP
    jb short skipDh
    cmp byte [tempServer], 0
    je short skipDh
    cmp byte [dhPhase], 2
    jne short dhAck
    cmp byte [tempMsg], 2
    jne short skipDh
    mov si, rx
    add si, 58
    call optionalIP
    jb short skipDh
    cmp byte [si], 0
    je short skipDh
    mov di, dhRequested
    call copy4
    mov di, dhChosen
    mov si, tempServer
    call copy4
    mov byte [rc], 0
skipDh:
    ret
dhAck:
    mov si, tempServer
    mov di, dhChosen
    call eq4
    jne short skipDh
    mov byte [dhResult], 19
    cmp byte [tempMsg], 6
    je short recordedDh
    cmp byte [tempMsg], 5
    jne short skipDh
    mov di, dhRequested
    mov si, rx
    add si, 58
    call eq4
    jne short skipDh
    call validateLease
recordedDh:
    mov byte [rc], 0
    ret
validateLease:
    mov byte [dhResult], 20
    mov ax, [tempLease]
    or ax, [tempLease+2]
    je short endValidate
    mov di, candidate
    mov si, dhRequested
    call copy4
    mov si, tempMask
    call copy4
    mov si, tempRouter
    call copy4
    mov si, autoPeer
    call copy4
    mov si, tempDNS
    mov cx, 8
    rep movsb
    mov byte [newMode], 68
    call checkProfile
    cmp byte [rc], 0
    jne short endValidate
    mov si, tempServer
    mov di, serverIP
    call copy4
    mov si, tempLease
    call copy4
    mov byte [dhResult], 0
endValidate:
    ret

dhEnvelope:
    cmp word [rxSize], 283
    jb short notBootp
    cmp word [rx+12], 0x0008
    jne short notBootp
    cmp byte [rx+14], 0x45
    jne short notBootp
    cmp byte [rx+23], 17
    jne short notBootp
    mov ax, [rx+20]
    and ax, 0xffbf
    jne short notBootp
    cmp word [rx+34], 0x4300
    jne short notBootp
    cmp word [rx+36], 0x4400
    jne short notBootp
    cmp word [rx+42], 0x0102
    jne short notBootp
    cmp byte [rx+44], 6
    jne short notBootp
    cmp word [rx+278], 0x8263
    jne short notBootp
    cmp word [rx+280], 0x6353
    jne short notBootp
    mov si, rx
    add si, 46
    mov di, dhXid
    call eq4
    jne short notBootp
    mov si, rx
    add si, 70
    mov di, myMAC
    call eq6
    jne short notBootp
    jmp short dhLengths
notBootp:
    stc
    ret
dhLengths:
    mov si, rx
    add si, 14
    mov cx, 10
    call checksum16
    or bx, bx
    jne short notBootp
    mov ah, [rx+16]
    mov al, [rx+17]
    cmp ax, 269
    jb short notBootp
    cmp ax, 1500
    ja short notBootp
    add ax, 14
    cmp ax, [rxSize]
    ja short notBootp
    mov di, rx
    add di, ax
    mov [optionsEnd], di
    sub ax, 34
    mov ch, [rx+38]
    mov cl, [rx+39]
    cmp ax, cx
    jne short notBootp
    cmp word [rx+40], 0
    je short goodUDP
    ; Reuse the validated IP header to form an aligned pseudo-header.
    ; Network addresses are bytes 26..33. Check the 12-byte prefix and
    ; the exact UDP data including a local pad byte for odd-length messages.
    mov ax, [rx+26]
    mov [rx+22], ax
    mov ax, [rx+28]
    mov [rx+24], ax
    mov ax, [rx+30]
    mov [rx+26], ax
    mov ax, [rx+32]
    mov [rx+28], ax
    mov word [rx+30], 0x1100
    mov ax, [rx+38]
    mov [rx+32], ax
    mov byte [di], 0
    mov si, rx
    add si, 22
    add cx, 13
    shr cx, 1
    call checksum16
    or bx, bx
    jne short badUDP
goodUDP:
    clc
    ret
badUDP:
    stc
    ret

; Walk bounded DHCP TLVs. Ignore unknown fields and PAD. For repeated
; configuration in a new reply never borrow addresses from the last one.
dhOptions:
    xor ax, ax
    mov di, tempMsg
    mov cx, 25
    rep stosb
    mov si, rx
    add si, 282
nextTLV:
    cmp si, [optionsEnd]
    jae short brokenTLV
    lodsb
    or al, al
    je short nextTLV
    cmp al, 255
    je short optionEnd
    cmp si, [optionsEnd]
    jae short brokenTLV
    mov bl, al
    lodsb
    xor ah, ah
    mov cx, ax
    mov dx, si
    add dx, cx
    cmp dx, [optionsEnd]
    ja short brokenTLV
    cmp bl, 53
    je short messageOption
    cmp bl, 54
    je short serverOption
    cmp bl, 51
    je short leaseOption
    cmp bl, 1
    je short maskOption
    cmp bl, 3
    je short routerOption
    cmp bl, 6
    je short dnsOption
advanceTLV:
    mov si, dx
    jmp short nextTLV
optionEnd:
    clc
    ret
brokenTLV:
    stc
    ret
messageOption:
    cmp cx, 1
    jne short brokenTLV
    lodsb
    mov [tempMsg], al
    jmp short advanceTLV
serverOption:
    mov di, tempServer
    jmp short singleOption
leaseOption:
    mov di, tempLease
    jmp short singleOption
maskOption:
    mov di, tempMask
singleOption:
    cmp cx, 4
    jne short brokenTLV
    jmp short saveOption
routerOption:
    mov di, tempRouter
    mov ax, 4
    jmp short listOption
dnsOption:
    mov di, tempDNS
    mov ax, 8
listOption:
    cmp cx, 4
    jb short brokenTLV
    mov bl, cl
    and bl, 3
    jne short brokenTLV
    cmp cx, ax
    jbe short saveOption
    mov cx, ax
saveOption:
    rep movsb
    jmp short advanceTLV

dhResult:
    db 0
optionsEnd:
    dw 0
%ifdef APP139
%else
tempMsg:
    db 0
tempServer:
    times 4 db 0
tempLease:
    times 4 db 0
tempMask:
    times 4 db 0
tempRouter:
    times 4 db 0
tempDNS:
    times 8 db 0
%endif
; Report on the active BIOS page, without calling DOS from a DOS driver.
showDOS:
    mov ah, 15
    int 0x10
    mov bl, 7
    mov si, statusStart
    call sayBIOS
    mov si, answerRC
    lodsb
    call charBIOS
    lodsb
    call charBIOS
    mov si, statusLookup
    xor ah, ah
    mov al, [rc]
    add ax, ax
    add si, ax
    mov si, [si]
    call sayBIOS
    cmp byte [rc], 1
    jb short printIp
    cmp byte [rc], 3
    jbe short endLine
printIp:
    cmp byte [savedIP], 0
    je short endLine
    mov si, labels
    mov di, savedIP
    mov cx, 6
moreIP:
    call sayBIOS
    push cx
%ifdef APP140
    call uiShowIP
%else
    mov cx, 4
partIP:
    mov al, [di]
    inc di
    xor ah, ah
    call sayDec
    cmp cx, 1
    je short lastIP
    mov al, 46
    call charBIOS
lastIP:
    loop partIP
%endif
    pop cx
    loop moreIP
endLine:
    mov al, 13
    call charBIOS
    mov al, 10
    jmp short charBIOS
sayDec:
    xor dx, dx
    push cx
    mov cx, 10
    div cx
    pop cx
    or ax, ax
    je short sayDigit
    push dx
    call sayDec
    pop dx
sayDigit:
    mov al, dl
    add al, 48
    jmp short charBIOS
sayBIOS:
    lodsb
    or al, al
    je short sayEnd
%ifdef APP140
    ; ASCII labels encode 3..15 spaces in one high-bit byte.
    cmp al, 128
    jb short sayOne140
    push cx
    and al, 127
    xor cx, cx
    mov cl, al
    mov al, 32
saySpaces140:
    call charBIOS
    loop saySpaces140
    pop cx
    jmp short sayBIOS
sayOne140:
    call charBIOS
    jmp short sayBIOS
%else
    call charBIOS
    jmp short sayBIOS
%endif
charBIOS:
    push bx
    push cx
    push si
    push di
    cmp byte [cmd], 7
    je short dosConsole
    cmp byte [cmd], 9
    jne short biosScreen
dosConsole:
    push dx
    mov dl, al
    mov ah, 2
    int 0x21
    pop dx
    jmp short biosDone
biosScreen:
    mov ah, 14
    int 0x10
biosDone:
    pop di
    pop si
    pop cx
    pop bx
sayEnd:
    ret
statusStart:
    db 'RDPBoOm LAN ',0
labels:
    db 13,10,'IP   ',0,'   Mask   ',0,13,10,'GW   ',0,'   Ping   ',0
    db 13,10,'DNS1 ',0,'   DNS2   ',0
statusLookup:
    dw pingOK,serialFail,serialFail,badProfile,noPacket,badBind,noMac
    dw failedTx,arpTimeout,badBind,failedTx,noReply,badRelease,noSettings
    dw badBind,failedTx,noOffer,failedTx,noAck,nak,badLease,noTarget
pingOK:
    db '  Ping OK',0
%ifdef APP140
serialFail:
    db '  Check COM and HTML profile.',0
badProfile:
    db '  Invalid IPv4 profile.',0
noPacket:
    db '  No packet driver at selected INT.',0
badBind:
    db '  Protocol busy or incompatible.',0
noMac:
    db '  No MAC address.',0
failedTx:
    db '  Ethernet send failed.',0
arpTimeout:
    db '  No ARP reply.',0
noReply:
    db '  ARP OK. No ping reply.',0
badRelease:
    db '  Protocol release failed.',0
noSettings:
    db '  Use RDPCON /DHCP or /LAN.',0
noOffer:
    db '  No DHCP offer.',0
noAck:
    db '  No DHCP ACK.',0
nak:
    db '  DHCP denied.',0
badLease:
    db '  Invalid DHCP settings.',0
noTarget:
    db '  DHCP OK. No ping target.',0

%else
serialFail:
    db '  Check the serial port and HTML profile.',0
badProfile:
    db '  Invalid IPv4 profile.',0
noPacket:
    db '  No Packet Driver at the configured interrupt.',0
badBind:
    db '  Protocol in use or incompatible driver.',0
noMac:
    db '  MAC address unavailable.',0
failedTx:
    db '  Ethernet transmission failed.',0
arpTimeout:
    db '  No ARP reply.',0
noReply:
    db '  ARP OK. No ping reply.',0
badRelease:
    db '  Could not release the protocol handle.',0
noSettings:
    db '  Run RDPCON /DHCP or RDPCON /LAN.',0
noOffer:
    db '  No DHCP offer.',0
noAck:
    db '  No DHCP acknowledgment.',0
nak:
    db '  DHCP request denied.',0
badLease:
    db '  Invalid DHCP settings.',0
noTarget:
    db '  DHCP OK. No ping target set.',0

%endif
%include "MAJ.INC"
%ifdef APP135
%include "APPLYEXE190.INC"
%endif
%ifdef APP139
%include "WORK139.INC"
%ifdef APP140
%include "TOOLS140.INC"
%endif
    align 2, db 0
work139:
%endif
%include "PLAY.INC"
%include "DIALOG.INC"
%include "LAB.INC"
%ifdef APP139
workLimit139:
%endif
%include "RAM.INC"
%ifdef APP139
%include "ARENA139.INC"
%endif
appEnd:
