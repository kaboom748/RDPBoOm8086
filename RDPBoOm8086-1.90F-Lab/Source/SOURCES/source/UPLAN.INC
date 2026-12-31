; Locally armed maintenance only. DOS remains in the foreground. No DOS
; file is opened until a complete signed package has passed verification.
; Return AL=0 for serial fallback, 1 for a full package, 2 for local exit.
upLAN:
    cmp byte [lanOwner], 2
    jne short ulInactive
    mov dx, ulStart
    call ulControl
    jb short ulInactive
    mov dx, ulReady
    call say
    call ulReceive
    push ax
    mov dx, ulStop
    call ulControl
    pop ax
    or al, al
    je short ulOffline
    ret
ulOffline:
    ; A different link must always restart at byte zero.
    cld
    push ds
    pop es
    mov di, xfLength
    mov cx, 7
    xor ax, ax
    rep stosw
    mov [upTotal], ax
    mov word [xfDigits], 0x3020
ulInactive:
    xor al, al
    ret
ulControl:
    mov bx, [fd]
    mov cx, 4
    mov ax, 0x4403
    int 0x21
    jb short ulControlEnd
    cmp ax, 4
    je short ulControlOK
    stc
    ret
ulControlOK:
    clc
ulControlEnd:
    ret

ulReceive:
    call dosClock
    mov [startTick], ax
    mov word [ulBudget], 0
ulPoll:
    mov ah, 1
    int 0x16
    je short ulIdle
    xor ah, ah
    int 0x16
    cmp al, 27
    jne short ulIdle
    mov dx, upCancel
    call say
    mov byte [exitCode], 2
    mov al, 2
    ret
ulIdle:
    ; Yield to the resident packet handler. Never bind IP twice or call
    ; Ethernet from inside a disk operation or a packet callback.
    int 0x28
    cld
    push ds
    pop es
    mov bx, [fd]
    mov dx, [upBuf]
    add dx, [upTotal]
    mov cx, 512
    mov ax, 0x4402
    int 0x21
    jb short ulLost
    cmp ax, 512
    je short ulBlock
    or ax, ax
    jne short ulLost
    call dosElapsed
    cmp ax, 1000
    jae short ulLost
    sub word [ulBudget], 1
    jne short ulPoll
ulLost:
    xor al, al
    ret

ulBlock:
    cmp word [upTotal], 0
    jne short ulMore
    mov si, [upBuf]
    mov di, ulTest
    mov cx, 8
    repe cmpsb
    jne short ulHeader
    mov cx, 504
ulPadding:
    lodsb
    or al, al
    jne short ulReject
    loop ulPadding
    mov dx, ulTestOK
    call say
    mov byte [exitCode], 0
    mov al, 2
    ret
ulHeader:
    mov si, [upBuf]
    mov di, upMagic
    mov cx, 8
    repe cmpsb
    jne short ulReject
    mov bx, [upBuf]
    mov ax, [bx+12]
    cmp ax, 1024
    jb short ulReject
    cmp ax, 32768
    ja short ulReject
    add ax, 304
    mov [xfLength], ax
    mov dx, xfMeter
    call say
ulMore:
    mov ax, [xfLength]
    sub ax, [upTotal]
    cmp ax, 512
    jbe short ulLast
    mov ax, 512
    add [upTotal], ax
    call xfAdvance
    jb short ulReject
    jmp near ulReceive
ulReject:
    mov dx, upReject
    call say
    mov al, 2
    ret
ulLast:
    add [upTotal], ax
    mov cx, 512
    sub cx, ax
    je short ulCount
    mov si, [upBuf]
    add si, [upTotal]
ulTail:
    cmp byte [si], 0
    jne short ulReject
    inc si
    loop ulTail
ulCount:
    call xfAdvance
    jb short ulReject
    xor ax, ax
    call xfAdvance
    jb short ulReject
    mov al, 1
    ret
ulBudget:
    dw 0
ulStart:
    db 'U122'
ulStop:
    db 'X122'
ulTest:
    db 'RBTEST22'
%ifdef APP140
ulReady:
    db 'LAN ready. 10 s per block. Esc cancels.',13,10,36
ulTestOK:
    db 'LAN test passed. No files changed.',13,10,36
ulSerial:
    db 13,10,'LAN unavailable. Restarting via COM.',13,10,36
ulNone:
    db 'LAN and COM unavailable.',13,10,36
%else
ulReady:
    db 'LAN ready. Waiting up to 10 s per block. Esc cancels.',13,10,36
ulTestOK:
    db 'LAN test passed. No files changed.',13,10,36
ulSerial:
    db 13,10,'LAN unavailable. Restarting over serial from the beginning.',13,10,36
ulNone:
    db 'Neither LAN nor serial is available.',13,10,36
%endif
