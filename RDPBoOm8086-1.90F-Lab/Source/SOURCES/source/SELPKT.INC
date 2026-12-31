%ifdef FULL155
; The validated startup option selects one fixed INT/RET pair. The
; table occupies disposable INIT bytes beyond the resident TCP store.
packetBoot:
    int 0x60
    ret
    int 0x61
    ret
    int 0x62
    ret
    int 0x63
    ret
    int 0x64
    ret
    int 0x65
    ret
    int 0x66
    ret
    int 0x67
    ret
    int 0x68
    ret
    int 0x69
    ret
    int 0x6a
    ret
    int 0x6b
    ret
    int 0x6c
    ret
    int 0x6d
    ret
    int 0x6e
    ret
    int 0x6f
    ret
    int 0x78
    ret
    int 0x79
    ret
    int 0x7a
    ret
    int 0x7b
    ret
    int 0x7c
    ret
    int 0x7d
    ret
    int 0x7e
    ret
    int 0x7f
    ret
%else
; SYS calls this only during INIT. Keep the selected entry and table resident.
%endif
selectPacket:
    xor ax, ax
    mov al, [pktInt]
    cmp al, 0x60
    jb short vectorError
    cmp al, 0x80
    jae short vectorError
    cmp al, 0x70
    jb short vectorOK
    cmp al, 0x78
    jb short vectorError
    sub al, 8
vectorOK:
    sub al, 0x60
    mov bx, ax
    add ax, ax
    add ax, bx
%ifdef FULL155
    add ax, packetBoot
    mov bx, ax
    mov ax, [bx]
    mov [packetTable], ax
%else
    add ax, packetTable
    mov [packetEntry], ax
%endif
    clc
    ret
vectorError:
    stc
    ret
