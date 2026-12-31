; 8086 row scanner. The supervisor supplies a confirmed display descriptor.
; DS=ES=CS, DF=0. One serialized supervisor owns tcpStore exclusively
; from the initial sweep until tdClose. No retained copy of a text page.
; A trusted local adapter supplies the validated visible origin, extent
; and generation, never a range from an input packet. AL=0 invalidates.
tdBegin:
    call tdFree
    jne short tdCancel
    cmp byte [tdState], 3
    jne short tdCopy
    repe cmpsw
    jne short tdFresh
    mov [tdFull], al
    jmp near tdScan
tdFree:
%ifdef NET142
    mov ah, [ntActive]
tdOwner:
    ; A proposed or established live attachment requires idleLock=1
    ; and tcpState=6. A standalone scan requires both to be zero.
    mov al, [tdAccess]
    sub al, 1
    or al, [umMode]
    jne short tdDescriptor
    cmp ah, [idleLock]
    jne short tdDescriptor
    or ah, ah
    je short tdCompare
    mov ah, 6
tdCompare:
    cmp ah, [tcpState]
%else
    ; ZF set only for access=1 and all three owners idle.
    mov al, [tdAccess]
    sub al, 1
    or al, [idleLock]
    or al, [umMode]
    or al, [tcpState]
%endif
tdDescriptor:
    ; Set up a copy or comparison without changing ZF.
    mov si, tdSource
    mov di, tdSaved
    mov cx, 5
    ret
tdPending:
    mov al, 2
tdGuard:
    cmp al, [tdState]
    jne short tdReturn
    call tdFree
    jne short tdReturn
    repe cmpsw
tdReturn:
    ret
%ifdef FULL151
    ; Only ntDetach calls txClose in this build. It has already
    ; revoked tdAccess and owns the entire workspace wipe.
%else
tdClose:
    call tdFree
    jne short tdCancel
    mov di, tcpStore
    mov cx, 768
    xor ax, ax
    rep stosw
    mov [tdAccess], al
    jmp short tdCancel
%endif
tdFresh:
    call tdDescriptor
tdCopy:
    rep movsw
    mov ax, [tdSaved]
    cmp ah, 7
    ja short tdCancel
    mov bx, 0xb800
    mov cx, [tdWidth]
    cmp al, 1
    ja short tdWide
    cmp cl, 40
    jne short tdCancel
    jmp short tdView
%ifdef FULL151
tdClose:
%endif
tdCancel:
    xor ax, ax
    mov [tdState], al
    ret
tdWide:
    cmp al, 3
    jbe short tdEighty
    cmp al, 7
    je short tdMda
    cmp al, 254
    jb short tdInvalid
    cmp cl, 20
    jb short tdInvalid
    cmp al, 254
    je short tdView
    mov bh, 0xb0
    jmp short tdView
tdMda:
    mov bh, 0xb0
tdEighty:
    cmp cl, 80
    jne short tdInvalid
tdView:
    ; DI immediately follows the descriptor at tdSeg.
    mov [di], bx
    mov ax, [tdOrigin]
    and al, 1
    jne short tdInvalid
    mov ax, [tdSpan]
    cmp ax, 32768
    ja short tdInvalid
    sub ax, [tdOrigin]
    jb short tdInvalid
    shr ax, 1
    mov bx, ax
    mov al, ch
    cmp al, 12
    jb short tdInvalid
    mul cl
    cmp ax, bx
    ja short tdInvalid
    ; Full refresh first, then rotate repairs once every four sweeps.
    xor ax, ax
    mov [tdRepair], ax
    inc ax
    mov [tdFull], al
tdScan:
    mov ax, [tdOrigin]
    mov [tdPtr], ax
    xor ax, ax
    mov [tdRow], ax
    inc ax
    mov [tdState], al
    ret
tdInvalid:
    jmp short tdCancel

; Return 1 skipped, 2 pending, 3 end. Only tdAck commits staged rows.
; Padding and other video pages are never copied. The workspace holds
; one 510-byte row plus 255 detector pairs at +512 (+516 for NET142).
tdStep:
    mov al, 1
    call tdGuard
    jne short tdInvalid
    mov ax, [tdRow]
    cmp al, [tdHeight]
    jb short tdRead
    mov ax, [tdRepair]
    ; AH cycles through 00h,40h,80h,C0h. Carry advances the row.
    add ah, 64
    jae short tdDone
    inc ax
    cmp al, [tdHeight]
    jb short tdDone
    xor ax, ax
tdDone:
    mov [tdRepair], ax
    mov al, 3
    jmp short tdResult
tdRead:
    ; tdGuard matched all five words, so CX is already zero.
    ; DI at tdSeg as above. tdPtr is the next word.
    mov si, [di+2]
    mov cl, [tdWidth]
    xor bx, bx
    xor dx, dx
    push ds
    mov ds, [di]
    mov di, tcpStore
tdLoop:
    lodsw
%ifdef VIEW150
    ; Never send a hidden character, even to a client that ignores the
    ; palette. Be conservative about bit 7 on blink/bright backgrounds.
    push ax
    mov al, ah
    and al, 15
    shr ah, 1
    shr ah, 1
    shr ah, 1
    shr ah, 1
    cmp al, ah
    je short vwInvisible
    and ah, 7
    cmp al, ah
vwInvisible:
    pop ax
    jne short vwVisible
    mov al, 32
vwVisible:
%endif
    stosw
    add bx, ax
    rol dx, 1
    xor dx, ax
    add dx, bx
    loop tdLoop
    pop ds
    mov [tdPtr], si
    mov [tdSum], bx
    mov [tdMix], dx
    mov al, 1
    call tdGuard
    jne short tdInvalid
    mov ax, [tdRow]
    mov di, ax
    shl di, 1
    shl di, 1
%ifdef NET142
    ; WebSocket control requests own bytes 384 through 514. The 255
    ; detector pairs fit exactly at 516..1535 with no alignment penalty.
    add di, tcpStore+516
%else
    add di, tcpStore+512
%endif
    mov [tdSlot], di
    cmp byte [tdFull], 1
    je short tdSend
    cmp ax, [tdRepair]
    je short tdSend
    mov si, tdSum
    mov cl, 2
    repe cmpsw
    je short tdAdvance
tdSend:
    mov al, 2
tdResult:
    mov [tdState], al
    ret
tdAck:
    call tdPending
    jne short tdAbort
    mov di, [tdSlot]
    mov si, tdSum
    movsw
    movsw
tdAdvance:
    mov ax, [tdRow]
    inc ax
    mov [tdRow], ax
    mov al, 1
    jmp short tdResult
tdAbort:
    xor cx, cx
    jmp near tdCancel

; An already staged row can omit copies of its final cell. The client
; repeats the last word, preserving attributes even for colored spaces.
; Return CX payload bytes or zero if the staging area is unavailable.
tdTrim:
    call tdPending
    jne short tdAbort
    ; The complete descriptor match leaves CX=0.
    mov cl, [tdWidth]
    mov bx, tcpStore
    add bx, cx
    add bx, cx
    dec bx
    dec bx
    mov ax, [bx]
    jmp short tdCheck
tdTail:
    dec bx
    dec bx
    cmp ax, [bx]
    jne short tdTrimmed
tdCheck:
    loop tdTail
tdTrimmed:
    ; Keep one final cell even when the entire row is identical.
    inc cx
    add cx, cx
    ret

%ifdef VIEW150
    align 2, db 0
%endif
tdSource:
    times 10 db 0
tdAccess:
    db 0
%ifdef RAM140
    ; Both the descriptor copy and every text cell use aligned words.
    align 2, db 0
%endif
tdSaved:
    db 0,0
tdWidth:
    db 0
tdHeight:
    db 0
tdOrigin:
    dw 0
tdSpan:
    dw 0
tdGeneration:
    dw 0
tdSeg:
    dw 0
tdPtr:
    dw 0
tdRow:
    dw 0
tdSlot:
    dw 0
tdSum:
    dw 0
tdMix:
    dw 0
tdRepair:
    dw 0
tdFull:
    db 0
tdState:
    db 0
tdEnd:
