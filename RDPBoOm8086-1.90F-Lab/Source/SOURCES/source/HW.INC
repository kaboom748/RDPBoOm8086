; Local inventory. RDPCON /HW works with or without RDPINFO and writes
; to DOS stdout. Menu pages 5 and 6 reuse the same queries on the BIOS
; display. No disk sectors, media, UART or mouse state are modified.
hwReport:
    call hwSystem
%ifdef APP140
    call reportCPU140
    call reportBase140
%else
    mov si, uiCpuLabel
    call uiLine
    call classifyCPU
    mov si, uiUnknown
    or al, al
    je short hwCpuType
    mov si, uiXT
    cmp al, 1
    je short hwCpuType
    mov si, uiAT
    cmp al, 2
    je short hwCpuType
    mov si, ui386
hwCpuType:
    call sayBIOS
    mov si, uiBase
    call uiLine
    int 0x12
    call sayDec
    mov si, uiVideo
    call uiLine
    call uiDisplay
%endif
    mov si, uiPortTitle
    call uiLine
    call uiList
    call hwDrives
    jmp near hwNewLine
hwLine:
    call hwNewLine
    jmp near sayBIOS
hwNewLine:
    mov al, 13
    call charBIOS
    mov al, 10
    jmp near charBIOS

hwSystem:
    mov si, hwTitle
    call uiLine
    mov byte [uiY], 7
    int 0x11
    mov [hwEq], ax
    mov si, hwModelLabel
    call uiLine
    ; Use only the official descriptor returned by INT 15h/C0h.
    ; XT BIOSes often lack it. No ROM model or date addresses.
    push bx
    push es
    push ds
    xor bx, bx
    mov es, bx
    mov ax, 0xc000
    stc
    int 0x15
    pop ds
    jb short hwConfigNo
    or ah, ah
    jne short hwConfigNo
    mov ax, es
    or ax, bx
    je short hwConfigNo
    cmp bx, 65526
    ja short hwConfigNo
    cmp word [es:bx], 8
    jb short hwConfigNo
    mov al, [es:bx+2]
    mov ah, [es:bx+4]
    mov [hwRevision], ah
    pop es
    pop bx
    call uiHex8
    mov si, hwRevLabel
    call uiLine
    mov al, [hwRevision]
    call uiNum
    jmp short hwConfigDone
hwConfigNo:
    pop es
    pop bx
    call uiNone
    mov si, hwRevLabel
    call uiLine
    call uiNone
hwConfigDone:
    mov si, hwEqLabel
    call uiLine
    mov ax, [hwEq]
    call uiHex
    mov si, hwFpuLabel
    call uiLine
    mov ax, [hwEq]
    and ax, 2
    call hwYesNo
    mov si, hwGameLabel
    call uiLine
    mov ax, [hwEq]
    and ax, 0x1000
    call hwYesNo
    mov si, hwComLabel
    call uiLine
    mov al, [hwEq+1]
    shr al, 1
    and al, 7
    call uiNum
    mov si, hwLptLabel
    call sayBIOS
    mov al, [hwEq+1]
    mov cl, 6
    shr al, cl
    call uiNum
    mov si, hwMouseLabel
    call uiLine
    call hwMouse
    mov si, hwNote
    jmp near uiLine
hwYesNo:
    mov si, hwNo
    je short hwBoolean
    mov si, hwYes
hwBoolean:
    jmp near sayBIOS

; Query the registered DOS vector. A bare IRET leaves the initialized
; registers unchanged and fails the version/type check. No mouse reset.
hwMouse:
    push bx
    mov ax, 0x3533
    int 0x21
    mov ax, es
    or ax, ax
    je short hwMouseNA
    cmp ax, 0xffff
    je short hwMouseNA
    xor bx, bx
    xor cx, cx
    mov ax, 0x24
    push ds
    int 0x33
    pop ds
    cld
    or bh, bh
    je short hwMouseNA
    cmp bh, 255
    je short hwMouseNA
    cmp ch, 1
    jb short hwMouseNA
    cmp ch, 5
    ja short hwMouseNA
    xor bx, bx
    mov bl, ch
    add bx, bx
    add bx, hwMouseTypes
    mov si, [bx]
    pop bx
    call sayBIOS
    cmp cl, 2
    jb short hwMouseEnd
    cmp cl, 15
    ja short hwMouseEnd
    mov si, hwIrq
    call sayBIOS
    mov al, cl
    jmp near uiNum
hwMouseNA:
    pop bx
    jmp near uiNone
hwMouseEnd:
    ret

hwDrives:
    mov si, hwTitleDisk
    call uiLine
    mov byte [uiY], 7
    int 0x11
    and al, 0xc1
    mov cl, 6
    mov byte [hwFloppy], 0
    mov ah, al
    and ah, 1
    je short hwNoFloppies
    shr al, cl
    add al, 1
    mov [hwFloppy], al
hwNoFloppies:
    mov si, hwFloppyLabel
    call uiLine
    mov al, [hwFloppy]
    call uiNum
    mov si, hwHardLabel
    call uiLine
    ; DL returned by INT 13h AH=08h reports the hard drive count.
    ; A BIOS error is not proof there are zero hard disks.
    mov byte [hwFixed], 0
    mov dl, 0x80
    call hwParams
    jb short hwCountNA
    cmp dl, 0x80
    jae short hwCountNA
    mov al, dl
    mov [hwFixed], al
    jmp short hwHardCount
hwCountNA:
    call uiNone
    jmp short hwLegend
hwHardCount:
    call uiNum
hwLegend:
    mov si, hwDiskColumns
    call uiLine
    mov byte [hwUnit], 0
    mov al, [hwFloppy]
    call hwDriveSet
    mov byte [hwUnit], 0x80
    mov al, [hwFixed]
    call hwDriveSet
    mov si, hwDiskNote
    jmp near uiLine
hwDriveSet:
    or al, al
    je short hwDriveDone
    cmp al, 4
    jbe short hwDriveBounded
    mov al, 4
hwDriveBounded:
    mov [hwRemain], al
hwDriveNext:
    call hwGeometry
    add byte [hwUnit], 1
    sub byte [hwRemain], 1
    jne short hwDriveNext
hwDriveDone:
    ret

; BIOS reports maximum cylinder and head indices, and a one-based
; sector count. Verify the response and guard BIOSes that touch ES:DI,
; DS, CF or IF. Query parameters only, never read or write sectors.
hwGeometry:
    mov si, hwDiskIndent
    call uiLine
    mov al, [hwUnit]
    call uiHex8
    mov si, hwGap
    call sayBIOS
    mov dl, [hwUnit]
    call hwParams
    jb short hwUnsupported
    mov al, cl
    and al, 63
    je short hwUnsupported
    mov [hwSector], al
    mov [hwHead], dh
    mov al, ch
    mov ah, cl
    mov cl, 6
    shr ah, cl
    inc ax
    call sayDec
    mov al, 47
    call charBIOS
    xor ax, ax
    mov al, [hwHead]
    inc ax
    call sayDec
    mov al, 47
    call charBIOS
    mov al, [hwSector]
    jmp near uiNum
hwUnsupported:
    jmp near uiNone
hwParams:
    pushf
    push bx
    push ds
    push es
    push di
    xor di, di
    mov es, di
    xor bx, bx
    xor cx, cx
    xor dh, dh
    mov ax, 0x0800
    stc
    int 0x13
    pop di
    pop es
    pop ds
    pop bx
    jb short hwBadDisk
    or ah, ah
    jne short hwBadDisk
    popf
    clc
    ret
hwBadDisk:
    popf
    stc
    ret

hwRevision:
    db 0
hwEq:
    dw 0
hwFloppy:
    db 0
hwFixed:
    db 0
hwUnit:
    db 0
hwRemain:
    db 0
hwSector:
    db 0
hwHead:
    db 0
%ifdef APP140
hwTitle:
    db '05',131,'BIOS and hardware',0
hwModelLabel:
    db 'BIOS model',135,0
hwRevLabel:
    db 'BIOS revision',132,0
hwEqLabel:
    db 'Equipment flags  ',0
hwFpuLabel:
    db 'Coprocessor',134,0
hwGameLabel:
    db 'Game port',136,0
hwComLabel:
    db 'BIOS ports',135,'COM ',0
hwLptLabel:
    db 132,'LPT ',0
hwMouseLabel:
    db 'Mouse INT 33h',132,0
hwNote:
    db 'BIOS and drivers. -- = unknown',0
hwNo:
    db 'Not reported',0
hwYes:
    db 'Yes',0
hwIrq:
    db ' IRQ ',0
hwMouseTypes:
    dw uiNA,hwBus,hwSerial,hwInport,hwPs2,hwHp
hwBus:
    db 'Bus',0
hwSerial:
    db 'Serial',0
hwInport:
    db 'InPort',0
hwPs2:
    db 'PS/2',0
hwHp:
    db 'HP',0
hwTitleDisk:
    db '06',131,'BIOS drives',0
hwFloppyLabel:
    db 'Floppy drives',132,0
hwHardLabel:
    db 'Hard drives',134,0
hwDiskColumns:
    db 'Drive',131,'Cylinders/heads/sectors',0
hwDiskIndent:
    db ' ',0
hwGap:
    db 132,0
hwDiskNote:
    db 'BIOS geometry. Up to 4 of each type.',0
%else
hwTitle:
    db '05   BIOS and hardware',0
hwModelLabel:
    db 'BIOS model       ',0
hwRevLabel:
    db 'BIOS revision    ',0
hwEqLabel:
    db 'Equipment flags  ',0
hwFpuLabel:
    db 'Coprocessor      ',0
hwGameLabel:
    db 'Game port        ',0
hwComLabel:
    db 'BIOS ports       COM ',0
hwLptLabel:
    db '    LPT ',0
hwMouseLabel:
    db 'Mouse INT 33h    ',0
hwNote:
    db 'BIOS and drivers. -- = unknown',0
hwNo:
    db 'Not reported',0
hwYes:
    db 'Yes',0
hwIrq:
    db ' IRQ ',0
hwMouseTypes:
    dw uiNA,hwBus,hwSerial,hwInport,hwPs2,hwHp
hwBus:
    db 'Bus',0
hwSerial:
    db 'Serial',0
hwInport:
    db 'InPort',0
hwPs2:
    db 'PS/2',0
hwHp:
    db 'HP',0
hwTitleDisk:
    db '06   BIOS drives',0
hwFloppyLabel:
    db 'Floppy drives    ',0
hwHardLabel:
    db 'Hard drives      ',0
hwDiskColumns:
    db 'Drive   Cylinders/heads/sectors',0
hwDiskIndent:
    db ' ',0
hwGap:
    db '    ',0
hwDiskNote:
    db 'BIOS geometry. Up to 4 of each type.',0
%endif
