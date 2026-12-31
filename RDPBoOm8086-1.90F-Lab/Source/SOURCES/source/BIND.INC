; Wait for the configured Ethernet II packet driver, including UMBs.
; Validate the full signature before any call. Keep missing/busy packet
; drivers cheap under IRQ0, including when a serial viewer is running.
probeLAN:
    mov dx, [lanTicks]
%ifdef APP190
    mov ax, dx
    sub ax, [lastAttempt]
    cmp ax, 18
    jb short probeDone
%else
    cmp dx, [lastAttempt]
    je short probeDone
%endif
    mov [lastAttempt], dx
    call packetProbe
    jb short probeDone
    mov [lanVector], si
    mov [lanVector+2], ax
bindLAN:
    mov si, lanARP
    call lanAccess
    jb short probeDone
    mov [lanHandle], ax
    mov bx, ax
    ; FTP Packet Driver 1.09 section 6.3. Supply the actual handle for
    ; older drivers too. driver_info returns DS:SI and destroys BX.
    mov ax, 0x01ff
    call lanCall
    jb short undoARP
    cmp cx, 0x0100
    jne short undoARP
    and al, 0xfb
    sub al, 1
    cmp al, 1
    ja short undoARP
    mov bx, [lanHandle]
    mov ax, 0x0600
    mov di, lanMAC
    mov cx, 6
    call lanCall
    jb short undoARP
    cmp cx, 6
    jne short undoARP
    mov si, lanMAC
    call unicast
    je short undoARP
    mov si, lanType
    call lanAccess
    jb short undoARP
    mov [lanHandleIP], ax
%ifdef RAM140
%ifdef POLL170
    ; Install optional scheduling only after DOS and the packet driver
    ; are available. The receiver is still closed and idleLock is set.
%ifdef APP170C
    ; Timer already installed at INIT.
%else
    call ltSetup
%endif
%endif
    ; Leave the overlay BEFORE publishing the shared receive buffer.
    jmp near lanReady
%else
    mov byte [lanOwner], 2
    mov byte [lanSlot], 0
%endif
probeDone:
    ret
undoARP:
    mov bx, [lanHandle]
    mov ax, 0x0300
    call lanCall
    jae short probeDone
    jmp near lanLost
lanAccess:
    push cs
    pop es
    mov di, lanReceive
    mov ax, 0x0201
    mov bx, 0xffff
    mov cx, 2
    xor dx, dx
%ifdef RAM140
    jmp near lanCall
%endif
