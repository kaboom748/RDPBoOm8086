; Full 1.52. One RT message per sweep, one WS fragment per TCP segment.
; DS = ES = CS, DF = 0 in the foreground service. A successful vtPrepare
; and vtSame bound the readable page. A mode change drops the whole batch.
; Only acknowledged segments may be overwritten. A lost ACK replays the
; same bytes. Abandoning a sweep invalidates all provisional row hashes.

%ifdef COM190
%else
; The checked TCP header ends at BX. Allow large segments only on a SYN
; advertising an MSS. Skip well-formed options without reading past BX.
fvOptions:
    mov word [fvMSS], 536
    mov si, lanBuf+54
fvOpt:
    cmp si, bx
    jae short fvOptEnd
    lodsb
    cmp al, 1
    je short fvOpt
    jb short fvOptEnd
    cmp si, bx
    jae short fvOptEnd
%ifdef FULL170
    ; Caller's checksum loop left CX zero. Option lengths fit CL.
    mov cl, [si]
%else
    xor cx, cx
    mov cl, [si]
%endif
    cmp cl, 2
    jb short fvOptEnd
    mov di, si
    dec di
    add di, cx
    cmp di, bx
    ja short fvOptEnd
    cmp al, 2
    je short fvFound
    mov si, di
    jmp short fvOpt
fvFound:
    cmp cl, 4
    jne short fvOptEnd
%ifdef FULL170
    mov ax, [si+1]
    xchg al, ah
%else
    mov ah, [si+1]
    mov al, [si+2]
%endif
    mov [fvMSS], ax
fvOptEnd:
    ret
%endif

%ifdef APP170G
; At IRQ level do not call vtPosition (it enters INT 10h). A change
; invalidates the entire candidate, including any provisional hashes.
vgPosition:
    cmp byte [ltIRQ], 0
    jne short vgPositionIRQ
    jmp near vtPosition
vgPositionIRQ:
    cmp byte [vwStop], 0
    jne short vgCancel
    call pfValid
    jne short vgCancel
    clc
    ret
vgCancel:
    stc
    ret

; Validate the exact row pointer, then copy at most eight words per
; masked interval into the already checked TCP record slot. There is no
; second screen buffer. The usual visibility mask runs in place before
; hashing or sending. ES remains CS and DS is restored before each POPF.
; Entry and exit SI = source byte offset, DI = record, CX = columns.
vgCopy:
    mov ax, 0xb800
    cmp byte [tdSource], 7
    jne short vgSource
    mov ah, 0xb0
vgSource:
    cmp ax, [tdSeg]
    jne short vgCancel
    mov al, [tdRow]
    mul cl
    add ax, ax
    add ax, [tdOrigin]
    cmp ax, si
    jne short vgCancel
    push di
    push cx
    mov bh, cl
vgSlice:
    pushf
    cli
    call pfValid
    jne short vgDiscardSlice
    cmp byte [vwStop], 0
    jne short vgDiscardSlice
    mov cx, 8
    push ds
    mov ds, [tdSeg]
    rep movsw
    pop ds
    popf
    sub bh, 8
    jne short vgSlice
    pop cx
    pop di
    clc
    ret
vgDiscardSlice:
    popf
    pop cx
    pop di
    stc
    ret
%endif

; Called only after the local grant and a complete page check.
%ifdef FULL155
ntStart:
    ; Only vwBegin calls this after vtSame verified the approved page.
    ; The immutable descriptor is stored in the first RT header itself.
%ifdef FULL170
    call vwSafe
    jae short fvAllowed
    ret
%else
    call vwSafe
    jae short fvAllowed
    xor al, al
    ret
%endif
fvAllowed:
    mov [txCursor], dx
    mov [ntCursor], dx
    xor cx, cx
    mov ax, [txId]
    inc ax
    jne short fvNumber
    inc ax
fvNumber:
    mov [txId], ax
    dec ax
    mov [txPrior], ax
%ifdef FULL170
    jne short fvDelta
    mov [tdRepair], cx
    inc ch
fvDelta:
    mov [txFull], ch
%else
    mov [txFull], cl
    jne short fvDelta
    mov byte [txFull], 1
    mov [tdRepair], cx
fvDelta:
%endif
%else
fvRefuse:
    xor al, al
    ret
ntStart:
    call vwSafe
    jb short fvRefuse
    cmp byte [tcpState], 6
    jne short fvRefuse
    cmp byte [umMode], 0
    jne short fvRefuse
    mov al, [tdSource+3]
    cmp al, 60
    ja short fvRefuse
    cmp byte [tdSource+2], 80
    ja short fvRefuse
    mov [txCursor], dx
    mov [ntCursor], dx
    mov ax, [txId]
    cmp ax, 65535
    jne short fvNumber
    xor ax, ax
fvNumber:
    mov [txPrior], ax
    inc ax
    mov [txId], ax
    mov byte [txFull], 0
    cmp ax, 1
    jne short fvDelta
    mov byte [txFull], 1
    mov word [tdRepair], 0
fvDelta:
    mov si, tdSource
    mov di, txDesc
    mov cx, 5
    rep movsw
%endif
    mov ax, [tdOrigin]
    mov [tdPtr], ax
    mov ax, 0xb800
    cmp byte [tdSaved], 7
    jne short fvColor
%ifdef FULL170
    mov ah, 0xb0
fvColor:
%else
    mov ax, 0xb000
fvColor:
%endif
    mov [tdSeg], ax
%ifdef FULL170
    mov [tdRow], cl
%ifdef APP170G
    ; A timer delta starts at the next unscanned row. Full baselines
    ; and foreground sweeps still start at zero. CH is the full flag.
    cmp byte [ltIRQ], 0
    je short vgFirstRow
    or ch, ch
    jne short vgFirstRow
    mov al, [vgNextRow]
    cmp al, [tdHeight]
    jae short vgFirstRow
    mov [tdRow], al
    mul byte [tdWidth]
    add ax, ax
    add [tdPtr], ax
vgFirstRow:
%endif
%else
    mov [tdRow], cx
%endif
%ifdef FULL155
    mov [fvTrimmedRows], cl
%ifdef FULL170
    mov ax, 65535
    mov [txCheck], ax
    inc ax
    inc ax
%else
    mov word [txCheck], 65535
    mov ax, 1
%endif
    mov [txState], ax
    mov [ntActive], al
    ; Fall through to the first batch.
%else
    mov [txCount], cl
    mov [fvTrimmedRows], cl
    mov word [txCheck], 65535
    mov al, 1
    mov [txState], al
    mov [ntActive], al
    ret
%endif

; A single outstanding fragment protects all screen data. At state 3
; its final ACK commits the cursor. No new sweep can begin before this.
ntPump:
    cmp byte [txState], 3
    jne short fvBatch
    mov ax, [txCursor]
    mov [txLast], ax
    mov byte [txState], 0
    ret
fvBatch:
    mov ax, [lanTicks]
    mov [fvTick], ax
%ifdef FULL155
    ; Continuations begin two bytes later. Their four-byte WS prefix
    ; can reuse ntCursor but never the end of the descriptor.
    mov si, tcpStore
    mov di, si
    cmp byte [txState], 2
    je short fvMore
    mov si, ntFirst
    mov di, txPair
%else
    mov si, txPair
    cmp byte [txState], 2
    je short fvMore
    mov si, ntFirst
%endif
fvMore:
    mov [fvBase], si
%ifdef FULL170
    mov ax, [vwWindow]
%else
    mov ax, [vwWindow]
    cmp ax, [fvMSS]
    jbe short fvPeer
    mov ax, [fvMSS]
fvPeer:
%endif
    ; Size the detector array for the verified height. With 25 rows,
    ; the RT header and 1,436 free bytes can fill an Ethernet segment.
    xor bx, bx
    mov bl, [tdHeight]
    shl bx, 1
    shl bx, 1
%ifdef APP190
    mov dx, kvmStoreEnd
%else
    mov dx, tcpStore+1536
%endif
    sub dx, bx
    mov [fvSlots], dx
    cmp ax, 1460
    jbe short fvLimit
    mov ax, 1460
fvLimit:
    sub ax, 4
    add ax, si
    cmp ax, dx
    jbe short fvSet
    mov ax, dx
fvSet:
%ifdef FULL155
    mov [fvEnd], ax
%ifdef APP170G
    ; A narrow window can fit a first row but not its four-byte seal.
    ; Finish this delta before reading anything else, even if the last
    ; fragment came from a foreground visit.
    cmp byte [ltIRQ], 0
    je short fvLoop
    cmp byte [txFull], 0
    jne short fvLoop
    cmp byte [txState], 2
    jne short fvLoop
    jmp near fvSeal
%endif
%else
    mov [fvEnd], ax
    mov di, txPair
%endif
fvLoop:
    cmp byte [vwStop], 0
    je short fvProceed
    jmp near tcpInvalid
fvProceed:
    mov al, [tdRow]
    cmp al, [tdHeight]
    jb short fvSpace
    jmp near fvSeal
fvSpace:
    ; No speculative read beyond a record slot. For an unchanged row
    ; the next comparison reuses that same slot.
%ifdef FULL170
    mov al, [tdWidth]
    xor ah, ah
    mov cx, ax
    add ax, ax
    add ax, di
%else
    mov al, [tdWidth]
    xor ah, ah
    add ax, ax
    add ax, di
%endif
    inc ax
    inc ax
    cmp ax, [fvEnd]
    jbe short fvRead
%ifdef COM190
    ; Only LAN may borrow the locked packet buffer.
%else
    ; On a sparse baseline, a trimmed tail can avoid one more network
    ; round trip. The packet driver cannot take the locked frame during
    ; this visit. Use its payload for one tentative row, only if the
    ; shortest possible tail could finish this screen here.
%ifdef FULL155
    mov al, [fvTrimmedRows]
    and al, [txState]
    and al, [txFull]
    je short fvSplit
%else
    cmp byte [fvTrimmedRows], 0
    je short fvSplit
    cmp byte [txState], 1
    jne short fvSplit
    cmp byte [txFull], 1
    jne short fvSplit
%endif
    mov al, [tdHeight]
    sub al, [tdRow]
    xor ah, ah
    inc ax
    shl ax, 1
    shl ax, 1
    add ax, di
    cmp ax, [fvEnd]
    ja short fvSplit
%ifdef APP181
    ; The serial visitor never owns the packet buffer, even when no
    ; packet driver has been found. Flush instead of borrowing its bytes.
    cmp byte [skLive], 0
    jne short fvSplit
%endif
    push di
    mov di, lanBuf+54
    jmp short fvCells
%endif
fvSplit:
    jmp near fvFlush
fvRead:
    push di
fvCells:
    inc di
    inc di
%ifdef FULL170
    mov si, [tdPtr]
%else
    mov si, [tdPtr]
    xor cx, cx
    mov cl, [tdWidth]
%endif
%ifdef APP170G
    cmp byte [ltIRQ], 0
    je short vgDirect
    call vgCopy
    jae short vgCopied
    pop di
    jmp near vwDropped
vgCopied:
    mov [tdPtr], si
    mov si, di
    xor bx, bx
    xor dx, dx
    push ds
    jmp short tdLoop
vgDirect:
%endif
    xor bx, bx
    xor dx, dx
    push ds
    mov ds, [tdSeg]
tdLoop:
    lodsw
    ; The common black-background attributes 01h..0Fh are visible.
%ifdef FULL170
    or ah, ah
    je short fvMask
    cmp ah, 16
    jb short fvVisible
%else
    cmp ah, 16
    jae short fvPalette
    or ah, ah
    jne short fvVisible
    jmp short fvMask
%endif
fvPalette:
    cmp al, 32
    je short fvVisible
    push ax
    mov al, ah
    and al, 15
    shr ah, 1
    shr ah, 1
    shr ah, 1
    shr ah, 1
    cmp al, ah
    je short fvTested
    and ah, 7
    cmp al, ah
fvTested:
    pop ax
    jne short fvVisible
fvMask:
    mov al, 32
fvVisible:
    stosw
    add bx, ax
    rol dx, 1
    xor dx, ax
    add dx, bx
    loop tdLoop
    pop ds
%ifdef APP170G
    cmp byte [ltIRQ], 0
    jne short vgInPlace
%endif
    mov [tdPtr], si
%ifdef APP170G
vgInPlace:
%endif
    mov ax, [tdRow]
    mov si, ax
    shl si, 1
    shl si, 1
    add si, [fvSlots]
    cmp byte [txFull], 1
    je short fvKeep
    cmp ax, [tdRepair]
    je short fvKeep
    cmp bx, [si]
    jne short fvKeep
    cmp dx, [si+2]
    jne short fvKeep
    pop di
    jmp short fvNext
fvKeep:
    mov [si], bx
    mov [si+2], dx
    ; Omit repeated copies of the final word, always retaining one.
    pop si
    dec di
    dec di
%ifdef FULL170
    push ax
    mov ax, [di]
%else
    mov bl, al
    mov ax, [di]
%endif
%ifdef FULL155
    ; LOOP in tdLoop leaves CX zero.
    mov cl, [tdWidth]
    dec cx
%else
    xor cx, cx
    mov cl, [tdWidth]
    dec cx
%endif
    dec di
    dec di
    ; Compare complete character/attribute words backwards. Restore
    ; DF before any branch, subroutine or return to foreground DOS.
    std
    repe scasw
    cld
    je short fvSame
    inc cx
fvSame:
    inc cx
%ifdef FULL170
    pop ax
    mov ah, cl
%else
    mov al, bl
    mov ah, cl
%endif
%ifdef COM190
    mov di, si
%else
    cmp cl, [tdWidth]
    je short fvPacked
    mov byte [fvTrimmedRows], 1
fvPacked:
%ifdef FULL170
    cmp di, lanBuf+216
    mov di, si
    jae short fvInPlace
%else
    cmp di, lanBuf+216
    jae short fvInPlace
%endif
    ; A tentative row was staged in lanBuf, outside the retained data.
%ifdef FULL170
    mov bx, cx
    inc bx
    add bx, bx
    add bx, di
%else
    mov di, si
    mov bx, cx
    add bx, cx
    add bx, di
    inc bx
    inc bx
%endif
    cmp bx, [fvEnd]
    jbe short fvAppend
    ; Nothing from this row has been sent. Resume at its first cell
    ; after the ACK. A full sweep always replaces the provisional hash.
    xor ax, ax
    mov al, [tdWidth]
    add ax, ax
    sub [tdPtr], ax
    jmp near fvFlush
fvAppend:
    stosw
    mov si, lanBuf+56
    rep movsw
    jmp short fvStored
fvInPlace:
%endif
%ifdef FULL155
%ifdef FULL170
    stosw
    add cx, cx
    add di, cx
%else
    mov di, si
    stosw
    add cx, cx
    add di, cx
%endif
%else
    mov [si], ax
    add cx, cx
    mov di, si
    add di, cx
    inc di
    inc di
%endif
fvStored:
%ifdef FULL170
    inc byte [txCount]
fvNext:
    inc byte [tdRow]
%else
    add byte [txCount], 1
fvNext:
    add byte [tdRow], 1
%endif
    ; No cursor BIOS lookup per row. Check the mode and full BDA
    ; descriptor before another row can be touched.
    push di
%ifdef APP170G
    call vgPosition
%else
    call vtPosition
%endif
    pop di
    jae short fvChecked
    jmp near vwDropped
fvChecked:
%ifdef APP170G
    cmp byte [ltIRQ], 0
    je short vgBatch
    ; The baseline requires every row in one message. Afterwards a
    ; one-row delta can be validated and published without waiting for
    ; the rest of the display. Unchanged rows can finish silently.
    cmp byte [txFull], 0
    je short fvSeal
    mov al, [tdRow]
    cmp al, [tdHeight]
    je short fvSeal
    cmp di, tcpStore
    ja short vgFlush
    ret
vgFlush:
    jmp near fvFlush
vgBatch:
%endif
    ; Yield regularly while searching a large, mostly unchanged page.
%ifdef FULL170
    mov al, [tdRow]
    cmp di, tcpStore
    jbe short fvQuiet
%else
%ifdef FULL155
    ; The smallest row is four bytes. Empty slots start at txPair
    ; or tcpStore, so either starts strictly before the first record end.
    cmp di, tcpStore
    jbe short fvQuiet
%else
    cmp di, txPair
    je short fvQuiet
%endif
    mov al, [tdRow]
%endif
    cmp al, [tdHeight]
    je short fvSeal
    mov ax, [lanTicks]
    sub ax, [fvTick]
    cmp ax, 2
    jae short fvFlush
    jmp short fvAgain
%ifdef FULL170
fvQuiet:
%else
fvQuiet:
    mov al, [tdRow]
%endif
    and al, 7
    jne short fvAgain
    ret
fvAgain:
    jmp near fvLoop

fvSeal:
    mov ax, [fvEnd]
    sub ax, di
    cmp ax, 4
    jb short fvFlush
%ifdef APP170G
    ; Advance the repair phase only at the bottom of the display.
    ; Sealing individual rows must not perturb the repair schedule.
    mov al, [tdRow]
    cmp al, [tdHeight]
    jae short vgWrap
    mov [vgNextRow], al
    jmp short vgKeepPhase
vgWrap:
    mov byte [vgNextRow], 0
%endif
    ; Refresh a rotating row every fourth sweep, even on a quiet page.
    mov ax, [tdRepair]
    add ah, 64
    jae short fvRotated
    inc ax
    cmp al, [tdHeight]
    jb short fvRotated
    xor ax, ax
fvRotated:
    mov [tdRepair], ax
%ifdef APP170G
vgKeepPhase:
%endif
    cmp byte [txCount], 0
    jne short fvTail
    mov ax, [txCursor]
    cmp ax, [txLast]
    jne short fvTail
    ; Silent sweep. Do not advance the frame number or emit a packet.
    mov ax, [txPrior]
    mov [txId], ax
    mov byte [txState], 0
%ifdef APP170G
    cmp byte [ltIRQ], 0
    je short vgSlow
    mov word [fvCadence], 1
    ret
vgSlow:
%endif
    mov word [fvCadence], 3
    ret
fvTail:
    mov al, 255
    mov ah, [txCount]
    stosw
    mov dl, 3
    jmp short fvHash
fvFlush:
    mov dl, 2
fvHash:
    ; Bytewise CRC-16/MODBUS using the 8086 parity flag. The running
    ; value includes the RT header only in the very first fragment.
    mov si, [fvBase]
    mov bx, [txCheck]
    mov cx, di
    sub cx, si
%ifdef APP190
    call crcSpan
%else
fvCRC:
    lodsb
    xor al, bl
    mov bl, bh
    mov bh, 0
    jp short fvEven
    xor bx, 0xc001
fvEven:
    mov ah, al
    xor al, al
    shr ax, 1
    xor bx, ax
    shr ax, 1
    xor bx, ax
    loop fvCRC
%endif
    mov [txCheck], bx
    ; Detect changes during the checksum and tentative tail copy too.
    push di
    push dx
%ifdef APP170G
    call vgPosition
%else
    call vtPosition
%endif
    pop dx
    pop di
    jae short fvVerified
    jmp near vwDropped
fvVerified:
    mov [txState], dl
%ifdef APP170H
    cmp dl, 3
    jne short fhNoArm
    mov byte [fhHoldValid], 0
fhNoArm:
%endif
    xor ax, ax
    cmp dl, 3
    jne short fvSend
    mov ax, [txCheck]
    stosw
    mov al, 128
    mov word [fvCadence], 1
fvSend:
    mov cx, di
    mov di, [fvBase]
    sub cx, di
    cmp di, ntFirst
    jne short fvHeader
    or al, 2
fvHeader:
    mov ah, cl
    cmp cx, 125
    jbe short fvShort
    dec di
    dec di
    mov [di], ch
    mov [di+1], cl
    mov ah, 126
    inc cx
    inc cx
fvShort:
    dec di
    dec di
    mov [di], ax
    inc cx
    inc cx
    mov [ntSource], di
    mov [tcpUsed], cx
    jmp near tcpLiveSend

; Wipe all provisional data before anything can reuse the TCP slot.
ntDetach:
    cmp byte [ntActive], 0
    je short fvBack
    push es
%ifdef FULL170
    push cs
    pop es
ntClear:
    xor ax, ax
%ifdef APP170G
    mov [vgNextRow], al
%endif
%else
    push cs
    pop es
    xor ax, ax
%endif
%ifdef FULL155
    ; Clear live state and the entire provisional header prefix.
    mov di, ntSource
    mov cx, 14
%else
    mov [ntActive], al
    mov [tdAccess], al
    mov [ntSource], ax
    mov di, txState
    mov cx, 6
%endif
    rep stosw
    ; Preserve only the immutable RT signature in the 22-byte header.
    mov di, txFull
%ifdef FULL170
    ; The 19 bytes before tcpStore and its six 256-byte pages
    ; form one erase span unless the update service owns the slot.
    mov cl, 19
    cmp byte [umMode], 0
    jne short fvKept
%ifdef COM190
    mov ch, 5
%else
    mov ch, 6
%endif
fvKept:
    rep stosb
%else
    mov cl, 19
    rep stosb
    cmp byte [umMode], 0
    jne short fvKept
ntWipe:
    mov di, tcpStore
    mov cx, 768
    rep stosw
fvKept:
%endif
    pop es
fvBack:
    ret

    align 2, db 0
%ifdef FULL170
fvTrimmedRows:
%else
fvTick:
    dw 0
fvSlots:
    dw 0
fvTrimmedRows:
%endif
%ifdef APP170G
    db 0
vgNextRow:
    ; Reuse the existing padding byte adjacent to fvTrimmedRows.
    db 0
%else
    db 0,0
%endif
fvMSS:
    dw 536
fvCadence:
    dw 3
ntSource:
    dw 0
fvBase:
    dw 0
fvEnd:
    dw 0
ntActive:
    db 0
tdAccess:
    db 0
%ifdef FULL155
    ; The source descriptor is shared with txDesc below.
%else
tdSource:
    times 10 db 0
%endif
tdRepair:
    dw 0
tdPtr:
    dw 0
tdSeg:
    dw 0
tdRow:
    dw 0
txState:
    db 0
txCount:
    db 0
txLast:
    dw 0
txCursor:
    dw 0
txTail:
txCheck:
    dw 0
%ifdef FULL170
ntPrefix:
    ; These scratch words are read only while constructing a batch.
    ; The first fragment header can reclaim them until its ACK.
fvTick:
    dw 0
fvSlots:
    dw 0
%else
ntPrefix:
    times 4 db 0
%endif
ntFirst:
txHead:
    db 82,84,1
txFull:
    db 0
txId:
    dw 0
txPrior:
    dw 0
%ifdef FULL155
tdSource:
tdSaved:
txDesc:
%else
tdSaved:
txDesc:
%endif
    db 0,0
tdWidth:
    db 0
tdHeight:
    db 0
tdOrigin:
    dw 0
    dw 0,0
ntCursor:
    dw 0
txPair:
    dw 0
txEnd:
