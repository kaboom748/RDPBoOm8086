; Shared table-free CRC-16/MODBUS for text, inventory and serial framing.
; BX = incoming CRC. DS:SI points to CX bytes (CX > 0, DF clear).
; The single-byte entry takes AL and CX=1 and never reads DS:SI.
; MOV preserves the parity of the XOR. No bit loop and no lookup table.
crcSpan:
    lodsb
crcOne:
    xor al, bl
    mov bl, bh
    mov bh, 0
    jp short crcEven
    xor bx, 0xc001
crcEven:
    mov ah, al
    xor al, al
    shr ax, 1
    xor bx, ax
    shr ax, 1
    xor bx, ax
    loop crcSpan
    ret
