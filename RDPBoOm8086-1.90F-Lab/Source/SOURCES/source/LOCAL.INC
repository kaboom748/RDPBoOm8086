; DOS console diagnostics, all transient. Panel uses the active BIOS page
; in text modes of at least 40x25. DOS keyboard waits still allow INT 28h.
localMenu:
    cld
%ifdef APP139
    call consoleText139
    jb short uiRefuse
%else
    xor bx, bx
    mov ax, 0x4400
    int 0x21
    jb short uiRefuse
    and dl, 0x81
    cmp dl, 0x81
    jne short uiRefuse
    mov bx, 1
    mov ax, 0x4400
    int 0x21
    jb short uiRefuse
    and dl, 0x82
    cmp dl, 0x82
    jne short uiRefuse
    call textMode
    jb short uiRefuse
%endif
    cmp byte [textRows], 25
    jb short uiRefuse
    mov bh, [textPage]
    mov ah, [textCols]
    mov al, [textNumber]
uiText:
    cmp ah, 40
    jb short uiRefuse
    mov [uiMode], al
    mov [uiColumns], ah
    mov [uiPage], bh
    mov bl, [textRows]
    mov [uiRows], bl
    mov bx, [textVbe]
    mov [uiVbe], bx
    sub ah, 40
    shr ah, 1
    mov [uiLeft], ah
    add ah, 2
    mov [uiX], ah
    call uiClear
    jmp short uiRefresh
uiRefuse:
    mov dx, uiNeedCon
    call say
uiError:
    mov byte [exitCode], 1
uiExit:
    push cs
    pop ds
    cld
    ret

uiRefresh:
    call uiRead
    jae short uiDraw
    call uiClear
    mov dx, uiReadError
    call say
    jmp short uiError
uiDraw:
    call uiPanel
    mov al, [uiTab]
    cmp al, 50
    je short uiShowNet
    cmp al, 51
    je short uiShowRam
    cmp al, 52
    je short uiShowPorts
    cmp al, 53
    je short uiShowHW
    cmp al, 54
    je short uiShowDrives
    call uiSystem
    jmp short uiWait
uiShowNet:
    call uiNetwork
    jmp short uiWait
uiShowRam:
    call uiMemory
    jmp short uiWait
uiShowPorts:
    call uiPorts
    jmp short uiWait
uiShowHW:
    call hwSystem
    jmp short uiWait
uiShowDrives:
    call hwDrives
uiWait:
    mov byte [uiY], 19
    mov si, [uiNotice]
    call uiLine
uiKeyboard:
    mov ah, 8
    int 0x21
    ; INT 10h/06 scrolls the active page. After the DOS keyboard wait,
    ; check the display again before any redraw, clear or snapshot.
    push ax
    call uiSameDisplay
    pop ax
    jae short uiKeyValid
    jmp near uiError
uiKeyValid:
    cmp al, 27
    je short uiQuit
    or al, al
    jne short uiAscii
    mov ah, 8
    int 0x21
    jmp short uiKeyboard
uiAscii:
    mov word [uiNotice], uiHint
    cmp al, 49
    jb short uiKeyboard
    cmp al, 54
    ja short uiLetter
    mov [uiTab], al
    jmp near uiRefresh
uiLetter:
    and al, 0xdf
    cmp al, 82
    jne short uiNotRefresh
    jmp near uiRefresh
uiNotRefresh:
    cmp al, 83
    jne short uiKeyboard
    call uiCapture
    jmp near uiRefresh
uiQuit:
    call uiClear
    jmp near uiExit

uiSameDisplay:
    call textMode
    jb short uiChanged
    mov ax, [textVbe]
    cmp ax, [uiVbe]
    jne short uiChanged
    mov al, [textPage]
    cmp al, [uiPage]
    jne short uiChanged
    mov al, [textNumber]
    cmp al, [uiMode]
    jne short uiChanged
    mov al, [textCols]
    cmp al, [uiColumns]
    jne short uiChanged
    mov al, [textRows]
    cmp al, [uiRows]
    jne short uiChanged
    clc
    ret
uiChanged:
    stc
    ret

; Read the current device state on each view change. A detached driver
; must never leave a stale address or counter displayed on screen.
uiRead:
    mov bx, [fd]
    mov dx, control
    mov cx, 77
    mov ax, 0x4402
    int 0x21
    jb short uiBad
    cmp ax, 77
    jne short uiBad
%ifdef APP140
    call controlID140
    jne short uiBad
%else
    cmp word [control], 0x4252
    jne short uiBad
    cmp word [control+2], 0x3131
    jne short uiBad
%endif
    cld
    clc
    ret
uiBad:
    stc
    ret

uiCapture:
    call uiRead
    jb short uiStoreError
    mov word [uiNotice], uiNoTx
    cmp word [uart], 0
    je short uiEndTx
    mov byte [uiY], 19
    mov si, uiWaitTx
    call uiLine
    call takeSnap
    cld
    mov bx, [fd]
    mov dx, control
    mov cx, 77
    mov ax, 0x4403
    int 0x21
    jb short uiStoreError
    cmp ax, 77
    jne short uiStoreError
    cmp byte [result], 1
    jne short uiEndTx
    mov word [uiNotice], uiSent
uiEndTx:
    ret
uiStoreError:
    mov byte [exitCode], 1
    mov word [uiNotice], uiNoSave
    ret

; The panel is 40 columns wide on all screens. No mode switch, page
; switch, cursor shape modification or direct video RAM access.
uiClear:
    xor cx, cx
    mov dh, 24
    mov dl, [uiColumns]
    sub dl, 1
    mov bh, 7
    mov ax, 0x0600
    int 0x10
    xor dx, dx
    mov bh, [uiPage]
    mov ah, 2
    int 0x10
    ret
uiFill:
    mov cl, [uiLeft]
    mov dl, cl
    add dl, 39
    cmp byte [textMono], 0
    je short uiPaint
    cmp bh, 0x1f
    mov bh, 0x0f
    je short uiPaint
    mov bh, 0x70
uiPaint:
    mov ax, 0x0600
    int 0x10
    ret
uiPanel:
    mov ch, 2
    mov dh, 3
    mov bh, 0x30
    call uiFill
    mov ch, 4
    mov dh, 20
    mov bh, 0x1f
    call uiFill
    mov ch, 21
    mov dh, 22
    mov bh, 0x70
    call uiFill
    mov byte [uiY], 2
    mov si, uiTitle
    call uiLine
    mov byte [uiY], 3
    mov si, uiTabs
    call uiLine
    mov byte [uiY], 21
    mov si, uiKeys
    call uiLine
    mov si, uiKeys2
    call uiLine
    mov byte [uiY], 5
    ret
uiLine:
    cmp byte [cmd], 7
    jne short uiPosition
    jmp near hwLine
uiPosition:
    mov dx, [uiX]
    add byte [uiY], 1
    mov bh, [uiPage]
    mov ah, 2
    push si
    int 0x10
    pop si
    mov bh, [uiPage]
    mov bl, 7
    cld
    jmp near sayBIOS
uiHex:
    push di
    mov di, uiDigits
    call hexword
    pop di
    mov si, uiDigits
    jmp near sayBIOS
uiHex8:
%ifdef APP140
    mov di, uiDigits+2
    call hexbyte
    mov si, uiDigits+2
    jmp near sayBIOS
%else
    mov di, uiDigits
    add di, 2
    call hexbyte
    mov si, uiDigits
    add si, 2
    jmp near sayBIOS
%endif
uiNum:
    xor ah, ah
    jmp near sayDec
uiNone:
    mov si, uiNA
    jmp near sayBIOS

uiSystem:
    mov si, uiSystemTitle
    call uiLine
    mov byte [uiY], 7
%ifdef APP140
    call reportCPU140
%else
    mov si, uiCpuLabel
    call uiLine
    call classifyCPU
    mov si, uiUnknown
    or al, al
    je short uiCpu
    mov si, uiXT
    cmp al, 1
    je short uiCpu
    mov si, uiAT
    cmp al, 2
    je short uiCpu
    mov si, ui386
uiCpu:
    call sayBIOS
%endif
    mov si, uiDos
    call uiLine
    mov al, [dosVersion]
    call uiNum
    mov al, 46
    call charBIOS
    mov al, [dosVersion+1]
    cmp al, 10
    jae short uiMinor
    mov al, 48
    call charBIOS
    mov al, [dosVersion+1]
uiMinor:
    call uiNum
%ifdef APP140
    call reportBase140
%else
    mov si, uiBase
    call uiLine
    int 0x12
    call sayDec
    mov si, uiVideo
    call uiLine
    call uiDisplay
%endif
    mov si, uiTextMode
    call uiLine
    mov al, [uiMode]
    call uiHex8
    mov si, uiWidth
    call sayBIOS
    mov al, [uiColumns]
    call uiNum
    mov si, uiPageLabel
    call sayBIOS
    mov al, [uiPage]
    call uiNum
    mov byte [uiY], 14
    mov si, uiSegment
    call uiLine
    mov ax, [driverSeg]
    call uiHex
    mov si, uiLow
    cmp word [driverSeg], 0xa000
    jb short uiBank
    mov si, uiHigh
uiBank:
    call sayBIOS
    mov si, uiResident
    call uiLine
    mov ax, [residentCount]
    call sayDec
    mov si, uiBytes
    jmp near sayBIOS

; Query only. Report a family only when the BIOS explicitly supplies
; an active display code. A color text mode alone does not identify VGA.
uiDisplay:
    push bx
    mov ax, 0x1a00
    mov bx, 0xffff
    int 0x10
    mov si, uiUnknown
    cmp al, 0x1a
    jne short uiVideoDone
    cmp bl, 12
    ja short uiVideoDone
    xor bh, bh
    add bx, bx
    add bx, uiDcc
    mov si, [bx]
uiVideoDone:
    pop bx
    jmp near sayBIOS

uiNetwork:
    mov si, uiNetTitle
    call uiLine
    mov byte [uiY], 7
    mov si, uiStatus
    call uiLine
    mov si, uiInactive
    mov al, [lanOwner]
    or al, al
    je short uiState
    mov si, uiWaiting
    cmp al, 1
    je short uiState
    mov si, uiLost
    cmp al, 2
    jne short uiState
    mov si, uiPending
    cmp byte [savedIP], 0
    je short uiState
    mov si, uiOnline
uiState:
    call sayBIOS
    mov si, uiDriverInt
    call uiLine
    mov al, [control+17]
    call uiHex8
    mov byte [uiY], 10
    mov di, savedIP
    mov si, uiIp
    call uiAddr
    mov si, uiMask
    call uiAddr
    mov si, uiGw
    call uiAddr
    mov di, dnsIP
    mov si, uiDns1
    call uiAddr
    mov si, uiDns2
    call uiAddr
    mov si, uiServer
    call uiAddr
    mov byte [uiY], 17
    mov si, uiPackets
    call uiLine
    mov ax, [pktSent]
    call sayDec
    mov si, uiRx
    call sayBIOS
    mov ax, [pktGot]
    jmp near sayDec
uiAddr:
    call uiLine
    mov ax, [di]
    or ax, [di+2]
    jne short uiShowIP
    add di, 4
    jmp near uiNone
%ifdef APP140
uiShowIP:
    push si
    mov si, di
    call acPrintAddress
    mov di, si
    pop si
    ret
%else
uiShowIP:
    mov cx, 4
uiOctet:
    mov al, [di]
    inc di
    call uiNum
    cmp cx, 1
    je short uiLast
    mov al, 46
    call charBIOS
uiLast:
    loop uiOctet
    ret

%endif
uiMemory:
    ; Clear previously printed service data before querying again.
    mov si, uiResetList
    mov cx, 6
uiReset:
    lodsw
    mov di, ax
    mov word [di], 0x3030
    cmp di, verE
    je short uiNext
    mov word [di+2], 0x3030
uiNext:
    loop uiReset
    mov word [umb], 0x4646
    call checkEms
    call checkXms
    call checkLink
    cld
    mov si, uiRamTitle
    call uiLine
    mov byte [uiY], 7
    mov si, uiBase
    call uiLine
    int 0x12
    call sayDec
    mov si, uiUpper
    call uiLine
    mov si, uiUnknown
    cmp word [umb], 0x3130
    je short uiUpperSet
    cmp word [umb], 0x3030
    jne short uiUpperShow
    mov si, uiOff
    jmp short uiUpperShow
uiUpperSet:
    mov si, uiOn
uiUpperShow:
    call sayBIOS
    mov byte [uiY], 10
    mov si, uiEms
    call uiLine
    mov si, verE
    mov cx, 2
    call uiVersion
    mov si, uiEtotal
    call uiLine
    mov si, totalE
    call uiValue
    mov si, uiEfree
    call uiLine
    mov si, freeE
    call uiValue
    mov byte [uiY], 14
    mov si, uiXms
    call uiLine
    mov si, verX
    mov cx, 4
    call uiVersion
    mov si, uiXfree
    call uiLine
    mov si, freeX
    call uiValue
    mov si, uiLargest
    call uiLine
    mov si, largestX
    call uiValue
    ret
uiVersion:
    cmp word [si], 0x3030
    jne short uiVer
    jmp near uiNone
uiVer:
    lodsb
    call charBIOS
    loop uiVer
    mov al, 104
    jmp near charBIOS
; The existing EMS/XMS diagnostics keep fixed-width hexadecimal fields.
; Convert quantities back to decimal for the local screen.
uiValue:
    mov cx, 4
    xor dx, dx
uiNibble:
    lodsb
    sub al, 48
    cmp al, 10
    jb short uiNumeric
    sub al, 7
uiNumeric:
    shl dx, 1
    shl dx, 1
    shl dx, 1
    shl dx, 1
    or dl, al
    loop uiNibble
    mov ax, dx
    jmp near sayDec

uiPorts:
    mov si, uiPortTitle
    call uiLine
    mov byte [uiY], 7
    mov si, uiSelected
    call uiLine
    mov al, [snapCom]
    call uiNum
    mov si, uiSelectedLpt
    call sayBIOS
    mov al, [snapLpt]
    call uiNum
    mov si, uiSpeed
    call uiLine
    cmp word [uart], 0
    je short uiNotSet
    xor cx, cx
    mov cl, [serialMode]
    and cl, 0x1e
    shr cl, 1
    or cx, cx
    je short uiNotSet
    cmp cx, 1
    jne short uiDivide
    mov si, uiMaxSpeed
    call sayBIOS
    jmp short uiList
uiDivide:
    mov dx, 1
    mov ax, 0xc200
    div cx
    call sayDec
    jmp short uiList
uiNotSet:
    call uiNone

; BIOS INT 11h gives counts, not a port/address lookup table.
; Never infer individual COM/LPT assignments from these counts.
uiList:
    mov byte [uiY], 10
    cmp byte [cmd], 7
    je short uiCountPorts
    mov si, uiAccessLabel
    call uiLine
    mov si, uiNA
    cmp word [uart], 0
    je short uiShowAccess
    mov si, uiSerialBIOS
    mov al, [serialMode]
    and al, 1
    je short uiShowAccess
    mov si, uiSerialFast
uiShowAccess:
    call sayBIOS
uiCountPorts:
    int 0x11
    mov [hwEq], ax
    mov si, uiCom
    call uiLine
    mov al, [hwEq+1]
    shr al, 1
    and al, 7
    call uiNum
    mov si, uiLpt
    call uiLine
    mov al, [hwEq+1]
    mov cl, 6
    shr al, cl
    mov [uiLptCount], al
    call uiNum
    cmp byte [cmd], 7
    je short uiListEnd
    mov si, uiLptState
    call uiLine
    mov dl, [snapLpt]
    or dl, dl
    je short uiLptNone
    cmp dl, [uiLptCount]
    ja short uiLptNone
    xor dh, dh
    dec dx
    ; Get status only. Never print or reset a printer.
    mov ah, 2
    int 0x17
    mov al, ah
    and ah, 1
    jne short uiLptNone
    call uiHex8
    jmp short uiLptNote
uiLptNone:
    call uiNone
uiLptNote:
    mov si, uiPortNote
    call uiLine
uiListEnd:
    ret

uiX:
    db 0
uiY:
    db 0
uiLeft:
    db 0
uiPage:
    db 0
uiMode:
    db 0
uiColumns:
    db 0
uiRows:
    db 0
uiVbe:
    dw 0
uiTab:
    db 49
uiNotice:
    dw uiHint
uiDigits:
    db '0000h',0
uiResetList:
    dw verE,totalE,freeE,verX,freeX,largestX
uiDcc:
    dw uiUnknown,uiMda,uiCga,uiUnknown,uiEga,uiEga,uiUnknown,uiVga,uiVga,uiUnknown,uiMcga,uiMcga,uiMcga
uiTitle:
    db 'RDPBoOm8086 1.32 LAB   DIAGNOSTICS',0
uiTabs:
    db '1 PC  2 IP  3 RAM  4 COM  5 HW  6 HD',0
%ifdef APP140
uiKeys:
    db '[R] Refresh',139,'[Esc] DOS',0
uiKeys2:
    db '[S] Send snapshot over serial',0
uiHint:
    db 'Choose page 1 to 6.',0
uiWaitTx:
    db 'Sending snapshot...',0
uiSent:
    db 'Snapshot sent. Check Inspector.',0
uiNoTx:
    db 'Serial port unavailable.',0
uiNoSave:
    db 'Driver I/O failed.',0
uiNeedCon:
    db 'Use a local text console.',13,10,'$'
uiReadError:
    db 'RDPINFO unavailable.',13,10,'$'
uiSystemTitle:
    db '01',131,'System',0
uiCpuLabel:
    db 'CPU family',135,0
uiXT:
    db '8086 / 8088',0
uiAT:
    db '80286',0
ui386:
    db '80386 or later',0
uiDos:
    db 'DOS version',134,0
uiBase:
    db 'Base RAM (KB)',132,0
uiVideo:
    db 'Display adapter  ',0
uiMda:
    db 'MDA',0
uiCga:
    db 'CGA',0
uiEga:
    db 'EGA',0
uiVga:
    db 'VGA',0
uiMcga:
    db 'MCGA',0
uiUnknown equ hwNo
uiTextMode:
    db 'Text mode',136,0
uiWidth:
    db '  Cols ',0
uiPageLabel:
    db '  Page ',0
uiSegment:
    db 'Driver segment',131,0
uiLow:
    db '  Base',0
uiHigh:
    db '  UMB',0
uiResident:
    db 'Resident size',132,0
uiBytes:
    db ' bytes',0
uiNetTitle:
    db '02',131,'Network',0
uiStatus:
    db 'Status',139,0
uiInactive:
    db 'On demand',0
uiWaiting:
    db 'Waiting for driver',0
uiLost:
    db 'Driver lost',0
uiPending:
    db 'Waiting for lease',0
uiOnline:
    db 'Active',0
uiDriverInt:
    db 'Packet driver',132,'INT ',0
uiIp:
    db 'IP',143,0
uiMask:
    db 'Subnet mask',134,0
uiGw:
    db 'Gateway',138,0
uiDns1:
    db 'DNS 1',140,0
uiDns2:
    db 'DNS 2',140,0
uiServer:
    db 'DHCP server',134,0
uiPackets:
    db 'Frames  TX ',0
uiRx:
    db 133,'RX ',0
uiRamTitle:
    db '03',131,'Memory',0
uiUpper:
    db 'UMB link',137,0
uiOn equ uiOnline
uiOff:
    db 'Inactive',0
uiEms:
    db 'EMS version',134,0
uiEtotal:
    db '16 KB pages',134,0
uiEfree:
    db 'Free pages',135,0
uiXms:
    db 'XMS version',134,0
uiXfree:
    db 'Free KB',138,0
uiLargest:
    db 'Largest block KB ',0
uiPortTitle:
    db '04',131,'BIOS ports',0
uiSelected:
    db 'Selected',137,'COM',0
uiSelectedLpt:
    db 131,'LPT',0
uiSpeed:
    db 'Baud rate',136,0
uiMaxSpeed:
    db '115200',0
uiAccessLabel:
    db 'Serial access',132,0
uiSerialBIOS:
    db 'BIOS INT 14h',0
uiSerialFast:
    db 'Direct UART',0
uiCom:
    db 'BIOS COM count',131,0
uiLpt:
    db 'BIOS LPT count',131,0
uiLptCount:
    db 0
uiLptState:
    db 'LPT status',135,0
uiPortNote:
    db 'INT 17h. -- = status unavailable',0
uiNA:
    db '--',0
%else
uiKeys:
    db '[R] Refresh           [Esc] DOS',0
uiKeys2:
    db '[S] Send snapshot over serial',0
uiHint:
    db 'Press 1 to 6 to select a page.',0
uiWaitTx:
    db 'Sending snapshot...',0
uiSent:
    db 'Snapshot sent. Check Inspector.',0
uiNoTx:
    db 'Serial port unavailable.',0
uiNoSave:
    db 'Driver read or write failed.',0
uiNeedCon:
    db 'This menu needs a local text console.',13,10,'$'
uiReadError:
    db 'RDPINFO unavailable.',13,10,'$'
uiSystemTitle:
    db '01   System',0
uiCpuLabel:
    db 'CPU family       ',0
uiXT:
    db '8086 / 8088',0
uiAT:
    db '80286',0
ui386:
    db '80386 or later',0
uiDos:
    db 'DOS version      ',0
uiBase:
    db 'Base RAM (KB)    ',0
uiVideo:
    db 'Display adapter  ',0
uiMda:
    db 'MDA',0
uiCga:
    db 'CGA',0
uiEga:
    db 'EGA',0
uiVga:
    db 'VGA',0
uiMcga:
    db 'MCGA',0
uiUnknown:
    db 'Not reported',0
uiTextMode:
    db 'Text mode        ',0
uiWidth:
    db '  Cols ',0
uiPageLabel:
    db '  Page ',0
uiSegment:
    db 'Driver segment   ',0
uiLow:
    db '  Base',0
uiHigh:
    db '  UMB',0
uiResident:
    db 'Resident size    ',0
uiBytes:
    db ' bytes',0
uiNetTitle:
    db '02   Network',0
uiStatus:
    db 'Status           ',0
uiInactive:
    db 'On demand',0
uiWaiting:
    db 'Waiting for driver',0
uiLost:
    db 'Driver lost',0
uiPending:
    db 'Waiting for lease',0
uiOnline:
    db 'Active',0
uiDriverInt:
    db 'Packet driver    INT ',0
uiIp:
    db 'IP               ',0
uiMask:
    db 'Subnet mask      ',0
uiGw:
    db 'Gateway          ',0
uiDns1:
    db 'DNS 1            ',0
uiDns2:
    db 'DNS 2            ',0
uiServer:
    db 'DHCP server      ',0
uiPackets:
    db 'Frames  TX ',0
uiRx:
    db '     RX ',0
uiRamTitle:
    db '03   Memory',0
uiUpper:
    db 'UMB link         ',0
uiOn:
    db 'Active',0
uiOff:
    db 'Inactive',0
uiEms:
    db 'EMS version      ',0
uiEtotal:
    db '16 KB pages      ',0
uiEfree:
    db 'Free pages       ',0
uiXms:
    db 'XMS version      ',0
uiXfree:
    db 'Free KB          ',0
uiLargest:
    db 'Largest block KB ',0
uiPortTitle:
    db '04   BIOS ports',0
uiSelected:
    db 'Selected         COM',0
uiSelectedLpt:
    db '   LPT',0
uiSpeed:
    db 'Baud rate        ',0
uiMaxSpeed:
    db '115200',0
uiAccessLabel:
    db 'Serial access    ',0
uiSerialBIOS:
    db 'BIOS INT 14h',0
uiSerialFast:
    db 'Direct UART',0
uiCom:
    db 'BIOS COM count   ',0
uiLpt:
    db 'BIOS LPT count   ',0
uiLptCount:
    db 0
uiLptState:
    db 'LPT status       ',0
uiPortNote:
    db 'INT 17h. -- = status unavailable',0
uiNA:
    db '--',0
%endif

