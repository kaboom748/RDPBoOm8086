; Foreground DOS text keyboard. The independently approved /keys or
; /desk endpoint can submit one complete BIOS word. Never read a physical key,
; hook a vector or expose a physical modifier in the outgoing protocol.
; rkMode 0 = not a keyboard session, 1 = awaiting the first complete
; screen, 2 = ready. No key may survive a close or display transition.
rkMode:
    db 0
rkFlags:
    db 0
rkWord:
    dw 0
rkTick:
    dw 0
%ifdef APP170H
rkTickHigh:
    dw 0
%endif

%ifdef FULL154
rmRequest:
    dw 0,0
rmX:
    dw 0
rmY:
    dw 0
rmDesk:
    db 0
%ifdef FULL155
mcStatus:
    db 0
%endif
%endif
; TCP already checked masking, sequence, segment length and FIN.
; The common receiver has assembled exactly one WebSocket message.
rkReceive:
    cmp byte [rkMode], 2
    jne short rkInvalid
    cmp byte [vwState], 3
    jne short rkInvalid
%ifdef FULL154
    cmp word [rkWord], 0
    jne short rkInvalid
%ifdef FULL155
%ifdef APP170C
    ; A status poll must not cancel a button waiting for its next AX=3
    ; sample. Check both repetitions of the mask before unmasking into
    ; the live coordinates. FE01 is internal and cannot come from a key.
    cmp byte [mcStatus], 64
    jne short rcOther
    cmp cx, 8
    jne short rcOther
    mov ax, [bx+6]
    cmp ax, [bx+10]
    jne short rcOther
    xor ax, [bx+2]
    inc ax
    jne short rcOther
    mov ax, [bx+8]
    cmp ax, [bx+12]
    jne short rcOther
    xor ax, [bx+4]
    inc ax
    jne short rcOther
    mov word [rkWord], 0xfe01
    ret
rcOther:
%endif
    call mcCancel
%endif
    cmp cx, 8
    jne short rkRegular
    jmp near rmReceive
rkRegular:
%endif
    cmp cx, 2
    jne short rkInvalid
%ifdef FULL154
    mov ax, [bx+6]
%else
    cmp word [rkWord], 0
    jne short rkInvalid
    mov ax, [bx+6]
%endif
    xor ax, [bx+2]
    je short rkInvalid
    cmp ah, 0xa6
    jbe short rkHold
    cmp ah, 0xe0
    je short rkHold
    cmp ah, 255
    jne short rkInvalid
    cmp al, 16
    je short rkHold
    cmp al, 32
    je short rkHold
    cmp al, 64
%ifdef APP170H
    je short rkHold
rkInvalid:
    jmp near tcpInvalid
%else
    jne short rkInvalid
%endif
rkHold:
%ifdef APP170I
    push bx
    mov bx, dgQueue
    call dgCount
    pop bx
%endif
%ifdef APP170H
    ; Publish the pending word last, after one IRQ-atomic clock snapshot.
    ; A timer visitor must never see a command with an old timestamp.
    pushf
    cli
    mov byte [agExpired], 0
    push ax
    mov ax, [lanTicks]
    mov [rkTick], ax
    mov ax, [lanTicks+2]
    mov [rkTickHigh], ax
    pop ax
    mov [rkWord], ax
    mov ax, [rkTick]
    popf
%else
    mov [rkWord], ax
    mov ax, [lanTicks]
    mov [rkTick], ax
%endif
    ret
%ifdef APP170H
%else
rkInvalid:
    jmp near tcpInvalid
%endif

; Called with the TCP slot idle, outside any incomplete text frame.
; Set carry when this visit has already used the transmitter.
rkPoll:
%ifdef APP170G
    ; After a changed page, wait for the peer's ordered barrier. This
    ; prevents a delayed old input from becoming valid on the new page.
    cmp byte [rkMode], 3
    je short rkNone
%endif
    cmp byte [ntActive], 1
    jne short rkNone
%ifdef APP170C
    ; Keep the original deadline. A status request never extends it.
    ; After consumption or local cancellation the coordinates are free.
    cmp word [rkWord], 0xfe01
    jne short rcUsual
    cmp byte [mcStatus], 64
    je short rkNone
    mov ax, 65535
    mov [rmX], ax
    mov [rmY], ax
rcUsual:
%endif
    push es
    mov ax, 0x40
    mov es, ax
    cmp word [rkWord], 0
    jne short rkCommand
    call rkLocks
    ; Compare both the ready byte and the last lock flags at once.
    mov ah, al
    mov al, 2
    cmp ax, [rkMode]
    jne short rkCommand
    pop es
rkNone:
    clc
    ret
rkCommand:
    pop es
    call vtSame
    jb short rkLost
    call vwSafe
    jb short rkLost
%ifdef FULL155
    xor cx, cx
    xchg cx, [rkWord]
%else
    mov cx, [rkWord]
%endif
    push es
    mov bx, 0x40
    mov es, bx
    or cx, cx
    jne short rkPending
%ifdef APP170G
    cmp word [rkMode], 0xff01
    jne short vgKeyReady
    mov byte [rkMode], 3
    jmp short vgReport
vgKeyReady:
%endif
    mov byte [rkMode], 2
%ifdef APP170G
vgReport:
%endif
    mov bl, 75
    jmp short rkReport
rkPending:
%ifdef FULL155
    ; The pending word has already been taken.
%else
    xor ax, ax
    mov [rkWord], ax
%endif
%ifdef FULL154
    cmp ch, 254
    jne short rkKeyAge
    pop es
    jmp near rmPoll
rkKeyAge:
%endif
%ifdef FULL155
    call mcAge
%else
    mov ax, [lanTicks]
    sub ax, [rkTick]
    cmp ax, 10
%endif
    jae short rkBusy
    ; Local typing takes priority. Do not consume, replace or return
    ; any queued character. Use only BIOS head/tail equality.
    mov ax, [es:26]
    cmp ax, [es:28]
    jne short rkBusy
    mov al, [es:23]
    and al, 15
    jne short rkBusy
    cmp ch, 255
    jne short rkStore
    ; An isolated byte update leaves Insert and both shifts alone.
    xor [es:23], cl
    jmp short rkAccepted
rkStore:
    ; BIOS AH=05 returns AL=0 only on success. A BIOS which leaves
    ; the sentinel alone reports busy. Never fall back to port writes.
    push ds
    push es
    mov ax, 0x05ff
%ifdef APP170D
    call ldKey
%else
    int 0x16
%endif
    pop es
    pop ds
    cld
    or al, al
    jne short rkBusy
rkAccepted:
%ifdef APP170I
    push bx
    mov bx, dgAccepted
    call dgCount
    pop bx
%endif
    mov bl, 65
    jmp short rkReport
rkLost:
%ifdef APP170G
    ; A changed page suspends the grant until the new text page is checked.
    ; The pending input must never be delivered on an unverified screen.
    jmp near vgRkLost
%else
    call tcpInvalid
    stc
    ret
%endif
rkBusy:
%ifdef APP170I
    push bx
    mov bx, dgBusy
    call dgCount
    pop bx
%endif
    mov bl, 66
rkReport:
    call rkLocks
    pop es
%ifdef OPT190F
rbPublish:
    call rbKeyFrame
%else
    mov [rkFlags], al
    add al, 48
    mov bh, al
    ; ES is back on the driver segment, with DF clear.
    mov di, tcpStore
    mov ax, 0x0281
    stosw
    mov ax, bx
    stosw
%ifdef FULL155
    mov ax, 4
%endif
%endif
%ifdef FULL155
rkReplySend:
    mov [tcpUsed], ax
%else
    mov word [tcpUsed], 4
%ifdef FULL154
rkReplySend:
%endif
%endif
    call tcpLiveSend
    stc
    ret
%ifdef OPT190F
; BL is the response type, AL the sampled shift flags. All callers
; have DS=ES=CS and DF=0. The IRQ expiry path publishes before POPF.
rbKeyFrame:
    mov [rkFlags], al
    add al, 48
    mov bh, al
    mov di, tcpStore
    mov ax, 0x0281
    stosw
    mov ax, bx
    stosw
    mov ax, 4
    ret
%endif
rkLocks:
    mov al, [es:23]
    mov cl, 4
    shr al, cl
    and al, 7
    ret

%ifdef FULL154
%include "RM154.INC"
%endif
