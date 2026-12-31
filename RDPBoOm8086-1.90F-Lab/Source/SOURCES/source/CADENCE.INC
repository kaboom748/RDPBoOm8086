; Local timing experiment, retained only by LAN profiles.
; No new interrupt vector, network operation or DOS call. INT 1Ch remains
; unchanged. A visit is one non-nested entry just before serviceLAN.
; While running, benchTotal and benchLast are timestamps. On /STAT they
; become durations modulo 2^32. All fields are little-endian.
%ifdef COM190
%else
%ifdef MINRAM
    ; Retain the shared clock, omit the measurement record.
%else
benchMark:
    db 'RB25MARK'
benchData:
    db 'RB25'
benchActive:
    dw 0,0
benchTotal:
    dw 0,0
benchCalls:
    dw 0,0
benchPeak:
    dw 0,0
benchLast:
    dw 0,0
benchEnd:
; Optional extended reply for /GEND. The first 24 bytes are unchanged.
; All memory figures are in paragraphs. Only the two bounds and the
; initial totals come from the foreground copy of RDPCON.
gameHead:
    dw 0
gameTop:
    dw 0
gameStart:
    dw 0,0
gameTick:
    dw 0
gameCount:
    dw 0
gameLow:
    dw 0,0
gameBad:
    dw 0
gameEnd:
%endif
%endif

; Read both halves together. Preserve the caller's interrupt state.
benchNow:
    pushf
    cli
    mov ax, [lanTicks]
    mov dx, [lanTicks+2]
    popf
    ret
%ifdef COM190
%else
%ifdef MINRAM
%else
; SI points to the fixed RB25 wire record. Its words at offsets 8, 12,
; 16 and 20 are the low halves of total, visits, peak and last.
; BP:CX = absolute tick, DX:AX = gap since last visit or start.
benchGap:
    call benchNow
    mov cx, ax
    mov bp, dx
    sub ax, [si+20]
    sbb dx, [si+22]
    cmp dx, [si+18]
    jb short benchDone
    ja short benchNew
    cmp ax, [si+16]
    jbe short benchDone
benchNew:
    mov [si+16], ax
    mov [si+18], dx
benchDone:
    ret
benchVisit:
    mov si, benchData
    call benchGap
    mov [si+20], cx
    mov [si+22], bp
    add word [si+12], 1
    adc word [si+14], 0
    ; The extension starts at offset 24. A zero head is timing only.
    mov bx, [si+24]
    or bx, bx
    je short gameSkip
    mov ax, cx
    sub ax, [si+32]
    cmp ax, 9
    jb short gameSkip
    mov [si+32], cx
    push es
    call gameScan
    pop es
gameSkip:
    ret

; Read MCB headers only, at most 128 per idle sample. DX is total free,
; DI the largest run. SI=FFFF distinguishes allocated from zero-length
; free blocks. Never modify a DOS block or follow a link into an UMB.
gameScan:
    mov bp, 128
    xor dx, dx
    xor di, di
    mov si, 0xffff
gameNext:
    mov es, bx
    mov al, [es:0]
    cmp al, 0x4d
    je short gameLength
    cmp al, 0x5a
    jne short gameInvalid
gameLength:
    mov cx, [es:3]
    inc bx
    mov ax, bx
    add ax, cx
    jb short gameInvalid
    cmp ax, [gameTop]
    jbe short gameBlock
    cmp bx, [gameTop]
    jne short gameInvalid
    cmp word [es:1], 8
    je short gameFound
gameInvalid:
    mov byte [gameBad], 1
    ret
gameBlock:
    cmp word [es:1], 0
    je short gameFree
    mov si, 0xffff
    jmp short gameAdvance
gameFree:
    inc si
    je short gameRun
    inc dx
gameRun:
    add dx, cx
    add si, cx
    cmp si, di
    jbe short gameAdvance
    mov di, si
gameAdvance:
    cmp byte [es:0], 0x5a
    je short gameFound
    mov bx, ax
    cmp bx, [gameTop]
    je short gameFound
    dec bp
    jne short gameNext
    jmp short gameInvalid
gameFound:
    cmp dx, [gameLow]
    jae short gameLargest
    mov [gameLow], dx
gameLargest:
%ifdef FULL170
    mov bx, gameCount
    cmp di, [bx+4]
    jae short gameCountIt
    mov [bx+4], di
gameCountIt:
    inc word [bx]
    jne short gameFull
    dec word [bx]
%else
    cmp di, [gameLow+2]
    jae short gameCountIt
    mov [gameLow+2], di
gameCountIt:
    mov ax, [gameCount]
    inc ax
    je short gameFull
    mov [gameCount], ax
%endif
gameFull:
    ret

%endif
; DS=CS, ES:BX=request, CX=length from fetchState. Never inspect discarded /WEB-only memory
; in the /IP or /DHCP profiles. Leave old maintenance operations intact.
benchOther:
    cmp byte [lanOwner], 2
    jne short benchBad
    cmp byte [lanWeb], 1
    jne short benchBad
    jmp near umIO
benchBad:
    jmp near ioBad
benchIO:
    mov di, [es:bx+14]
    ; Check the end once for every branch, including exact segment end.
    mov dx, di
    add dx, cx
    jae short benchRangeOK
    jne short benchBad
benchRangeOK:
%ifdef MINRAM
    ; The ordinary request is already handled in fetchState. Only
    ; maintenance may accept any other length, after the same checks.
    jmp short benchOther
%else
    cmp al, 3
    jne short benchWrite
; Read once. Include any idle-free interval after the last visit, even
; if the whole measurement took place without a single INT 28h.
benchRead:
    mov si, benchData
    mov dx, 24
    cmp word [si+24], 0
    je short benchExpected
    mov dl, 42
benchExpected:
    ; Any other length is handled (or refused) by maintenance IOCTL.
    cmp cx, dx
    jne short benchOther
    mov es, [es:bx+16]
    push cx
    cmp byte [si+4], 0
    je short benchCopy
    call benchGap
    mov [si+20], ax
    mov [si+22], dx
    sub cx, [si+8]
    sbb bp, [si+10]
    mov [si+8], cx
    mov [si+10], bp
benchCopy:
    pop cx
    shr cx, 1
    rep movsw
benchClear:
    push cs
    pop es
    mov di, benchActive
%ifdef FULL170
    mov cl, 19
%else
    mov cx, 19
%endif
    xor ax, ax
    rep stosw
    ret
benchWrite:
    cmp cx, 8
    je short benchCheck
    cmp cx, 16
    jne short benchOther
benchCheck:
    mov bp, cx
    push es
    mov es, [es:bx+16]
    mov si, benchMark
    mov cl, 4
    repe cmpsw
    jne short benchReject
    cmp bp, 8
    je short benchAccept
    mov ax, [es:di]
    cmp ax, 0x50
    jb short benchReject
    cmp ax, [es:di+2]
    jae short benchReject
    cmp word [es:di+2], 0xa000
    jbe short benchAccept
benchReject:
    pop es
    jmp near benchBad
benchAccept:
    mov dx, es
    pop es
    mov si, di
    call benchClear
    cmp bp, 8
    je short benchBegin
    push ds
    mov ds, dx
    mov di, gameHead
    mov cl, 4
    rep movsw
    pop ds
    dec ax
%ifdef FULL170
    ; DI is gameTick, the counter stays zero.
    add di, 4
    stosw
    stosw
%else
    mov [gameLow], ax
    mov [gameLow+2], ax
%endif
benchBegin:
    call benchNow
    mov [gameTick], ax
    mov [benchTotal], ax
    mov [benchTotal+2], dx
    mov [benchLast], ax
    mov [benchLast+2], dx
    mov byte [benchActive], 1
    ret
%endif

%endif
