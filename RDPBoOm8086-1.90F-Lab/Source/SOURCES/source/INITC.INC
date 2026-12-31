report:
    mov ax, 0x3000
    int 0x21
    mov [dosVersion], ax
    mov bl, ah
    xor ah, ah
    mov di, dosMajor
    call decimal
    mov al, bl
    xor ah, ah
    mov di, dosMinor
    call decimal
    ; Dates, ROM IDs and I/O addresses are absent from the baseline API.
    int 0x12
    cmp ax, 640
    jbe short conventional
    mov byte [pendingKB], 1
    mov byte [ram], 63
    jmp short videoMode
conventional:
    mov di, ram
    call decimal
videoMode:
    mov ah, 15
    int 0x10
    and al, 127
    mov di, mode
    call hexbyte
    mov al, ah
    xor ah, ah
    mov di, cols
    call decimal
    mov al, bh
    xor ah, ah
    mov di, pageNumber
    call decimal
    ; BIOS INT 13h/08h reports the number of hard disk units in DL.
    mov dx, 0x0080
    mov ah, 8
    stc
    int 0x13
    jb short noHardDisk
    cmp dl, 127
    ja short noHardDisk
    mov al, dl
    xor ah, ah
    mov di, disks
    call decimal
noHardDisk:
    int 0x11
    mov [equipmentWord], ax
    mov di, equipment
    call hexword
    mov al, ah
    shr al, 1
    and al, 7
    mov [comCount], al
    mov al, ah
    mov cl, 6
    shr al, cl
    mov [lptCount], al
    mov ax, [equipmentWord]
    and al, 2
    je short noFpu
    mov byte [fpu], 49
noFpu:
    mov ax, [equipmentWord]
    and al, 1
    je short noFloppy
    mov ax, [equipmentWord]
    mov cl, 6
    shr al, cl
    add al, 49
    mov [floppies], al
noFloppy:
    mov ah, 2
    int 0x16
    mov di, keyboard
    call hexbyte
    cmp byte [bad], 0
    jne short output
    mov al, [selCom]
    mov ah, [comCount]
    mov di, comMark
    call checkSelected
    mov al, [selLpt]
    mov ah, [lptCount]
    mov di, lptMark
    call checkSelected
%ifdef COM190
    jmp short output
%else
%ifdef APP190
    cmp byte [skOnly], 1
    je short output
    cmp byte [trMode], 4
    jae short output
%endif
    call packetProbe
    jb short output
%endif
    mov al, [pktInt]
    mov di, pkt
    call hexbyte
    mov byte [di], 104
output:
    cmp byte [bad], 0
    je short print
    mov dx, warning
    mov ah, 9
    int 0x21
print:
    mov dx, title
    mov ah, 9
    int 0x21
    ret

; INT 11h advertises counts, not physical addresses.
equipmentWord:
    dw 0
comCount:
    db 0
lptCount:
    db 0
checkSelected:
    and al, 15
    mov byte [di], 43
    cmp al, ah
    jbe short checked
    mov byte [di], 45
checked:
    ret

; Convert to decimal digits. DI points to the last position.
decimal:
    push bx
    push dx
    mov bx, 10
decLoop:
    xor dx, dx
    div bx
    add dl, 48
    mov [di], dl
    dec di
    or ax, ax
    jne short decLoop
    pop dx
    pop bx
    ret
%ifdef INITTXT_OVERLAY
    ; LAN.INC placed these fields in the initial receive buffer.
%else
%include "INITTXT.INC"
%endif

; IP must be four decimal octets with an unicast first byte. The
; service only replies to inbound peers. No routing table is needed.
readIP:
    cmp byte [lanOwner], 0
    jne short ipBad
    call upper
    cmp al, 80
    jne short ipBad
    call readChar
    cmp al, 61
    jne short ipBad
    mov di, lanIP
    mov bp, 4
ipOctet:
    xor bx, bx
    xor dx, dx
ipDigit:
    call readChar
    cmp al, 48
    jb short ipSep
    cmp al, 57
    ja short ipSep
    inc dx
    cmp dx, 3
    ja short ipBad
    sub al, 48
    xor ah, ah
    add bx, bx
    add ax, bx
    add bx, bx
    add bx, bx
    add bx, ax
    cmp bx, 255
    ja short ipBad
    jmp short ipDigit
ipSep:
    or dx, dx
    je short ipBad
    mov [di], bl
    inc di
    dec bp
    je short ipComplete
    cmp al, 46
    je short ipOctet
ipBad:
    jmp near invalid
ipComplete:
    cmp al, 47
    je short ipFinish
    cmp al, 32
    ja short ipBad
ipFinish:
    mov al, [lanIP]
    or al, al
    je short ipBad
    cmp al, 127
    je short ipBad
    cmp al, 224
    jae short ipBad
    mov ax, [lanIP]
    mov [savedIP], ax
    mov ax, [lanIP+2]
    mov [savedIP+2], ax
    inc cx
    dec si
    mov byte [lanOwner], 1
    or byte [enableLog], 2
    mov byte [tx], 1
    jmp near parse
