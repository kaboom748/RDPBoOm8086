; Discarded after CONFIG.SYS. Foreground code repeats this check once
; on entry. Direct I/O requires a recognized base in the BIOS COM table.
; /BIOS skips the table entirely. Always retain the logical COM number.
choosePort:
    mov word [serialBase], 0
    mov bx, [uart]
    dec bx
    cmp bx, 3
    ja short chosen
    mov al, [serialMode]
    and al, 1
    je short chosen
    push es
    mov ax, 0x40
    mov es, ax
    add bx, bx
    mov dx, [es:bx]
    pop es
    cmp dx, 0x3f8
    je short knownUART
    cmp dx, 0x2f8
    je short knownUART
    cmp dx, 0x3e8
    je short knownUART
    cmp dx, 0x2e8
    je short knownUART
    mov byte [serialMode], 24
    ret
knownUART:
    mov [serialBase], dx
chosen:
    ret
