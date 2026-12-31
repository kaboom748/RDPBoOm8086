; RDPCON 1.40 shares these routines between local foreground tools.

reportCPU140:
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
    jmp near sayBIOS
reportBase140:
    mov si, uiBase
    call uiLine
    int 0x12
    call sayDec
    mov si, uiVideo
    call uiLine
    jmp near uiDisplay

; CX:BX unsigned value, DI end of caller-owned field, SI = 10.
decimal140:
measureDigit:
    mov ax, cx
    xor dx, dx
    div si
    mov cx, ax
    mov ax, bx
    div si
    mov bx, ax
    add dl, 48
    dec di
    mov [di], dl
    or ax, cx
    jne short measureDigit
    ret

; CX is either 24 (/STAT) or 42 (/GEND). Preserve the requested
; count independently of the value DOS leaves in CX.
readTiming140:
    mov dx, measureData
    mov ax, 0x4402
    push cx
    int 0x21
    pop cx
    jb short timingInvalid140
    cmp ax, cx
    jne short timingInvalid140
    cmp word [measureData], 0x4252
    jne short timingInvalid140
    cmp word [measureData+2], 0x3532
    jne short timingInvalid140
    cmp word [measureData+6], 0
    jne short timingInvalid140
    mov ax, [measureData+4]
    ret
timingInvalid140:
    stc
    ret

controlID140:
    cmp word [control], 0x4252
    jne short controlChecked140
    cmp word [control+2], 0x3131
controlChecked140:
    ret

; Failed binds own no handle. Release on every later failure before
; returning carry. A failed release also sets the orphan flag as before.
bindMAC140:
    call bindType
    jb short noMAC140
    mov byte [rc], 6
    mov bx, [handle]
    mov ax, 0x0600
    mov cx, 6
    mov di, myMAC
    call pktCall
    jb short stopMAC140
    cmp cx, 6
    jne short stopMAC140
    mov si, myMAC
    call unicast
    je short stopMAC140
    clc
    ret
stopMAC140:
    call release
noMAC140:
    stc
    ret

finishFrame140:
    mov [sendFrom], si
    call frameCRC
    mov word [di], 0x0a0d
    add di, 2
    mov [sendTo], di
    ret
