; Boot banner is no longer needed after installing the hooks.
trShow:
    xor ax, ax
    mov al, [trMode]
    or al, al
    je short trSilent
    add ax, ax
    mov bx, triLabels
    add bx, ax
    mov dx, [bx]
    mov ah, 9
    int 0x21
trSilent:
    ret
triLabels:
    dw 0,triAutoLAN,triAutoCOM,triOnlyLAN,triOnlyCOM,triOff
triAutoLAN:
    db 'Auto. Prefer LAN.',13,10,'$'
triAutoCOM:
    db 'Auto. Prefer COM.',13,10,'$'
triOnlyLAN:
    db 'LAN only.',13,10,'$'
triOnlyCOM:
    db 'COM only.',13,10,'$'
triOff:
    db 'Transports off. Local wake only.',13,10,'$'
