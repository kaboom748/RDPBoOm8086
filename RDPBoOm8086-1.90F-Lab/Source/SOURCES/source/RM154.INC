; The /desk grant also allows reading mouse status and setting the
; position. No reset, vector hook, button injection or counter reads.
; Two mask pairs. Sentinel FFFF in all four words means sample only.
rmBad:
    jmp near tcpInvalid
rmReceive:
%ifdef FULL155
    cmp byte [rmDesk], 0
    je short rmBad
%else
    cmp byte [rmDesk], 1
    jne short rmBad
%endif
    mov si, tcpStore+390
    sub bx, 2
    mov di, rmRequest
    mov cl, 2
    call umUnmask
%ifdef FULL170
    ; Y below 8000h means an ordinary move or a marked left drag.
    ; 8000h..FFFEh are reserved. Only the LAN TEXT grant allows drags.
    cmp ax, 32768
    jae short mtControl
    cmp byte [rmX+1], 128
    jb short rmOK
    cmp byte [rmDesk], 3
    je short rmOK
    jmp short rmBad
mtControl:
    inc ax
    jne short rmBad
    mov ax, [rmX]
    cmp ax, 65535
    je short mcTryPoll
    cmp byte [rmDesk], 2
    jb short rmBad
    cmp ax, 0x8004
    je short rmOK
    sub ax, 0x8001
    cmp ax, 1
    ja short rmBad
    jmp short rmOK
mcTryPoll:
    mov ax, [rmRequest]
    and ax, [rmRequest+2]
    inc ax
    jne short rmBad
rmOK:
%else
    or ax, [rmX]
    cmp ax, 32768
    jb short rmOK
%ifdef FULL155
    cmp byte [rmDesk], 2
    jne short mcTryPoll
    mov ax, [rmY]
    inc ax
    jne short rmBad
    mov ax, [rmX]
    cmp ax, 0x8004
    je short rmOK
    sub ax, 0x8001
    cmp ax, 1
    jbe short rmOK
mcTryPoll:
%endif
    mov di, rmRequest
    mov ax, 65535
    mov cl, 4
    repe scasw
    jne short rmBad
rmOK:
%endif
    mov ax, 0xfe00
    jmp near rkHold

; After vtSame and the local grant check, with no pending screen data.
rmPoll:
    mov di, tcpStore
    mov ax, 0x0682
    stosw
    xor bx, bx
    mov es, bx
%ifdef FULL155
    mov ax, [es:204]
    mov [di+2], ax
%endif
    mov ax, [es:206]
%ifdef FULL155
    mov [di+4], ax
%endif
    push cs
    pop es
    inc ax
    cmp ax, 1
    jbe short rmNone
    xor cx, cx
    mov ax, 0x24
    call rmCall
    inc ax
    je short rmNone
    sub bh, 1
    cmp bh, 254
    jae short rmNone
    mov al, ch
    sub al, 1
    cmp al, 4
    ja short rmNone
%ifdef APP190
    call skMouseGuard
    jae short skMouseContinue
    stc
    ret
skMouseContinue:
%endif
    mov [di], ch
    call rmRead
    jb short rmNone
    mov ax, [rmX]
%ifdef FULL155
    inc ax
    jne short mcAction
%ifdef FULL170
    ; X=FFFFh can also mean a drag to column 32767.
    cmp byte [rmY+1], 128
    jb short mcAction
%endif
    ; AX is zero after the poll sentinel rolled over.
    xchg al, [mcStatus]
    or [di], al
    jmp short rmReport
mcAction:
%else
    inc ax
    je short rmReport
%endif
    ; Refuse an old command or any change since the last local sample.
%ifdef FULL155
    call mcAge
    jae short rmRefuse
    call mcStationary
    jne short rmRefuse
%else
    mov ax, [lanTicks]
    sub ax, [rkTick]
    cmp ax, 10
    jae short rmRefuse
    or bl, bl
    jne short rmRefuse
    cmp cx, [rmRequest]
    jne short rmRefuse
    cmp dx, [rmRequest+2]
    jne short rmRefuse
%endif
%ifdef FULL155
    cmp word [rmX], 32768
    jb short mcMove
    jmp near mcArm
mcMove:
%endif
    mov cx, [rmX]
    mov dx, [rmY]
    mov ax, 4
    call rmCall
    call rmRead
    jae short rmReport
rmNone:
    xor ax, ax
    mov cx, 3
    rep stosw
    jmp short rmSend
rmLost:
    jmp near rkLost
rmRefuse:
    or byte [di], 128
rmReport:
    mov [di+1], bl
    mov [di+2], cx
    mov [di+4], dx
rmSend:
    call rmSafe
    jb short rmLost
%ifdef FULL155
    mov ax, 8
%else
    mov word [tcpUsed], 8
%endif
    jmp near rkReplySend
rmRead:
    mov ax, 3
    mov bx, 65535
    mov cx, bx
    mov dx, bx
    call rmCall
    inc bx
    je short rmNoSample
    dec bx
    and bl, 7
    ret
rmNoSample:
    stc
    ret
rmCall:
    call rmSafe
    jb short rmNoSample
%ifdef FULL155
    push ax
    push es
    xor ax, ax
    mov es, ax
    call mcDriver
    pop es
    pop ax
    jne short rmNoSample
%endif
    push di
    push ds
    push es
    int 0x33
    pop es
    pop ds
    pop di
    cld
    ret

; A mouse driver can itself change the display or yield to an IRQ.
; An invalid layout stays invalid even if a later read is attempted.
rmSafe:
    push ax
    push bx
    push cx
    push dx
    push di
    call vtSame
    jb short rmReturn
    call vwSafe
rmReturn:
    pop di
    pop dx
    pop cx
    pop bx
    pop ax
    ret

%ifdef FULL155
%include "MC155.INC"
%endif
