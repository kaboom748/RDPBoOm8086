%ifdef FULL155
; Keep exactly one selected interrupt. INIT validates the local packet
; number against the boot table before copying the selected two bytes.
; This slot is immutable once the startup routine returns.
packetEntry:
    dw packetTable
packetTable:
    int 0x60
    ret
packetTableEnd:
%else
; Ethernet interrupt from local startup configuration only.
; Reject the hardware IRQ block (70h-77h). Each table entry is
; exactly INT imm8 + RET. No instructions are patched at runtime.
packetEntry:
    dw 0
packetTable:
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
packetTableEnd:
%endif

; DOS GET INTERRUPT VECTOR, called by the foreground or from INT 28h.
; The Packet Driver specification defines its signature at entry + 3.
; Accept both conventional and upper memory. Do not probe a low vector,
; video aperture or an entry whose signature would wrap the address.
packetGet:
%ifdef APP170C
    ; Take the physical vector atomically, without calling DOS.
    pushf
    cli
    xor ax, ax
    mov es, ax
    mov al, [pktInt]
    shl ax, 1
    shl ax, 1
    mov bx, ax
    les bx, [es:bx]
    mov ax, es
    popf
    ret
%else
    mov al, [pktInt]
    mov ah, 0x35
    int 0x21
    mov ax, es
    ret
%endif
%ifdef RAM140
    ; The one-time probe lives in the locked Ethernet buffer.
%else
%include "PROBE.INC"
%endif
