; Inventory, report dispatcher, CRC and hex formatting. Shared by all SYS profiles.
result:
    db 0
pendingKB:
    db 0
serialReport:
    cmp byte [pendingKB], 0
    je short sendInventory
    call refreshSize
sendInventory:
    mov si, wire
    mov di, wireEnd
sendFrame:
%ifdef FULL170
%ifdef APP181
%ifdef APP190
    ; No synchronous legacy output on a pending or dedicated port.
%ifdef OPT190F
    cmp word [trMode], 0
%else
    cmp byte [skBootWait], 0
    jne short trSendBlocked
    cmp byte [trMode], 0
%endif
    jne short trSendBlocked
%endif
    cmp byte [skArmed], 0
    je short skLegacyFree
%ifdef APP190
trSendBlocked:
%endif
    stc
    jmp short biosSendEnd
skLegacyFree:
%endif
    ; CF is the transfer result, even when serialOpen fails.
    call serialOpen
    jb short biosSendEnd
    call serialWrite
    pushf
    call serialClose
    popf
biosSendEnd:
    sbb al, al
    inc al
    mov [result], al
    ret
%else
    mov byte [result], 0
    call serialOpen
    jb short biosSendEnd
    call serialWrite
    jb short finishSerial
    mov byte [result], 1
finishSerial:
    call serialClose
biosSendEnd:
    ret
%endif

; Legacy inventory wire format.
wire:
    db '@RB02|'
fields:
    db '00.00|00|00/00/00|0000|00000|00|000|00000|000|0|0|00|0|0|'
    db '----|----|----|----|----|----|----|--'
star:
    db '*'
crc:
    db '0000',13,10
wireEnd:
%ifdef APP190
%include "CRCSPAN.INC"
%endif
; SI: first byte, DI: first byte after payload. CRC-16/MODBUS in hex.
frameCRC:
    mov bx, 0xffff
%ifdef STREAM141
%ifdef FULL170
%ifdef APP190
    ; Every legacy record includes at least the fixed wire prefix.
    mov cx, di
    sub cx, si
    call crcSpan
%else
%include "CRCLOOP.INC"
%endif
crcEnd:
%else
    call crcNext
%endif
%else
%include "CRCLOOP.INC"
%endif
    mov byte [di], 42
    inc di
    mov ax, bx
hexword:
    push ax
    mov al, ah
    call hexbyte
    pop ax
hexbyte:
    push ax
%ifdef FULL155
    push cx
    mov cl, 4
    shr al, cl
    pop cx
%else
    shr al, 1
    shr al, 1
    shr al, 1
    shr al, 1
%endif
    call nibble
    pop ax
    and al, 15
nibble:
%ifdef FULL170
    ; Convert a nibble to '0'..'9' or 'A'..'F' in three instructions.
    cmp al, 10
    sbb al, 0x69
    das
%else
    cmp al, 10
    jb short number
    add al, 7
number:
    add al, 48
%endif
    mov [di], al
    inc di
    ret

%ifdef STREAM141
%ifdef FULL170
    ; The byte loop is already inline in frameCRC.
%else
%include "CRCLOOP.INC"
    ret
crcEnd:
%endif
%endif
%ifdef FULL155
; plain aliases the variable portion of modeWire.
%else
plain:
    times 9 db 0
%endif
