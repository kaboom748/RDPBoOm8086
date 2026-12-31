; DS:SI through DI exclusive, running CRC-16/MODBUS in BX.
; The caller supplies at least one byte.
crcNext:
    lodsb
    xor bl, al
    mov cx, 8
crcBit:
    shr bx, 1
    jae short crcNoPoly
    xor bx, 0xa001
crcNoPoly:
    loop crcBit
    cmp si, di
    jb short crcNext
