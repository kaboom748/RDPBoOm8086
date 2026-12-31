; /RAM exercises /LAB with a read-only survey of the conventional arena.
; MS-DOS 5-7 layout, tested with simulated DOS 6.22 structures. INT 21h
; AH=52h returns ES:BX. The first arena segment is the word at BX-2.
; Walk only the type, owner and length fields. Never modify MCBs, link
; UMBs, change an allocation strategy or allocate test blocks.
ramBefore:
%ifdef APP140
    call gameSurvey
%else
    mov ax, 0x3000
    int 0x21
    cmp al, 5
    jb short ramUnsupported
    cmp al, 7
    ja short ramUnsupported
    call ramSurvey
%endif
    jb short ramUnsupported
    mov [ramA], dx
    mov [ramA+2], di
    mov ax, [ramTop]
    mov [ramCeiling], ax
    mov ax, [ramHead]
    mov [ramOrigin], ax
    clc
    ret
ramUnsupported:
    call dlgSame
    jb short ramReject
    mov dx, ramUnavailable
    call say
ramReject:
    stc
    ret

; Sample while the ACTIVE indicator owns the same buffer as the prompt.
ramDuring:
    mov byte [ramActive], 1
    call ramSurvey
    jb short ramProblem
    mov [ramB], dx
    mov [ramB+2], di
    mov al, [ramFound]
    mov [ramOwner], al
    ret
ramProblem:
    mov byte [ramBad], 1
    ret

; Return DX total and DI largest in paragraphs, CF on an invalid chain.
; Freeze neither DOS nor the clock. This is foreground-only code.
ramSurvey:
    push es
    push bp
    int 0x12
    cmp ax, 64
    jb short ramInvalid
    cmp ax, 640
    ja short ramInvalid
    mov cl, 6
    shl ax, cl
    mov [ramTop], ax
    xor bx, bx
    mov es, bx
    mov ah, 0x52
    int 0x21
    cmp bx, 2
    jb short ramInvalid
    mov ax, es
    cmp ax, 0x50
    jb short ramInvalid
    dec bx
    mov dx, bx
    mov cl, 4
    shr dx, cl
    add ax, dx
    jb short ramInvalid
    cmp ax, [ramTop]
    jae short ramInvalid
    dec bx
    mov bx, [es:bx]
    cmp bx, 0x50
    jb short ramInvalid
    cmp bx, [ramTop]
    jae short ramInvalid
    mov [ramHead], bx
    cmp word [ramOrigin], 0
    je short ramScan
    cmp bx, [ramOrigin]
    jne short ramInvalid
    mov ax, [ramTop]
    cmp ax, [ramCeiling]
    jne short ramInvalid
    jmp short ramScan
ramInvalid:
    pop bp
    pop es
    stc
    ret
ramScan:
    xor dx, dx
    xor di, di
    xor si, si
    mov byte [ramPrev], 0
    mov byte [ramSeen], 0
    mov byte [ramFound], 0
    mov bp, 1024
ramNext:
    dec bp
    je short ramInvalid
    mov es, bx
    mov al, [es:0]
    cmp al, 0x4d
    je short ramLength
    cmp al, 0x5a
    jne short ramInvalid
ramLength:
    mov cx, [es:3]
    inc bx
    mov ax, bx
    add ax, cx
    jb short ramInvalid
    cmp ax, [ramTop]
    jbe short ramFields
    ; Some UMB links use a DOS-owned bridge at the final paragraph.
    ; Never enter video RAM or count any part of the bridge as free.
    cmp bx, [ramTop]
    jne short ramInvalid
    cmp word [es:1], 8
    jne short ramInvalid
    jmp near ramEnd
ramFields:
    ; BX payload segment, AX next header, CX size, no pointer wraps.
    cmp word [es:1], 0
    je short ramFree
    mov byte [ramPrev], 0
    xor si, si
    push ax
    mov ax, [psp]
    cmp [es:1], ax
    jne short ramOther
    cmp bx, ax
    jne short ramTestOwner
    cmp cx, 16
    jb short ramOther
    mov byte [ramSeen], 1
ramTestOwner:
    cmp bx, [dlgSeg]
    jne short ramOther
    cmp cx, 150
    jb short ramOther
    mov byte [ramFound], 1
ramOther:
    pop ax
    jmp short ramAdvance
ramFree:
    ; Combine adjacent free blocks arithmetically. A later DOS allocation
    ; can reclaim each intervening MCB paragraph, even before a merge.
    cmp byte [ramPrev], 0
    je short ramNewRun
    inc dx
    inc si
ramNewRun:
    mov byte [ramPrev], 1
    add dx, cx
    add si, cx
    cmp si, di
    jbe short ramTestFree
    mov di, si
ramTestFree:
    cmp bx, [dlgSeg]
    ja short ramAdvance
    push cx
    mov cx, [dlgSeg]
    add cx, 150
    jb short ramSkipRange
    cmp ax, cx
    jb short ramSkipRange
    mov byte [ramFound], 2
ramSkipRange:
    pop cx
ramAdvance:
    cmp byte [es:0], 0x5a
    je short ramEnd
    cmp ax, [ramTop]
    je short ramEnd
    mov bx, ax
    jmp near ramNext
ramEnd:
    cmp byte [ramSeen], 1
    je short ramValid
    jmp near ramInvalid
ramValid:
    pop bp
    pop es
    clc
    ret

; Preserve the normal exit reason if the checks succeed. Do not write the
; report onto a new active page or a graphics screen after a display change.
ramNoSpace:
    call dlgSame
    jb short ramSilent
    mov dx, ramNoBlock
    jmp short ramFailure
ramFinish:
    jae short ramReleased
    call dlgSame
    jb short ramSilent
    mov dx, ramReleaseFail
    jmp short ramFailure
ramReleased:
    cmp byte [exitCode], 1
    je short ramSilent
    call dlgSame
    jb short ramSilent
    call ramSurvey
    jb short ramIncomplete
    cmp byte [ramBad], 0
    jne short ramIncomplete
    mov [ramC], dx
    mov [ramC+2], di
    call dlgSame
    jb short ramSilent
    jmp short ramSummary
ramIncomplete:
    mov dx, ramUnavailable
ramFailure:
    call say
ramSilent:
    mov byte [exitCode], 1
    jmp near exitLocal

ramSummary:
    mov dx, ramTitle
    call say
    mov si, ramA
    mov dx, ramStartLabel
    call ramRow
    cmp byte [ramActive], 1
    je short ramLiveRow
    mov dx, ramSkipped
    call say
    jmp short ramFinalRow
ramLiveRow:
    mov si, ramB
    mov dx, ramLiveLabel
    call ramRow
ramFinalRow:
    mov si, ramC
    mov dx, ramEndLabel
    call ramRow
    mov dx, ramOutside
    mov ax, [dlgSeg]
    cmp ax, [ramTop]
    jae short ramFailure
    mov dx, ramNotFree
    cmp byte [ramFound], 2
    jne short ramFailure
    cmp byte [ramActive], 1
    jne short ramCompare
    mov dx, ramUnconfirmed
    cmp byte [ramOwner], 1
    jne short ramFailure
    mov dx, ramUsed
    mov ax, [ramA]
    sub ax, [ramB]
    jb short ramCompare
    push ax
    call say
    pop ax
    call ramDecimal
    mov dx, ramCR
    call say
ramCompare:
    mov dx, ramChanged
    mov ax, [ramA]
    cmp ax, [ramC]
    jne short ramMismatch
    mov ax, [ramA+2]
    cmp ax, [ramC+2]
    jne short ramMismatch
    mov dx, ramRestored
    call say
    jmp near exitLocal
ramMismatch:
    jmp near ramFailure

ramRow:
    push si
    call say
    pop si
    push si
    mov ax, [si]
    call ramDecimal
    pop si
    mov ax, [si+2]
    call ramDecimal
    mov dx, ramCR
    jmp near say

; AX paragraphs to a right-aligned seven-character byte count.
; This is a 20-bit result even on a PC with just 640 KiB.
ramDecimal:
    mov bx, 16
    mul bx
    mov bx, ax
    mov cx, dx
    mov di, ramDigits
    mov ax, 0x2020
    mov [di], ax
    mov [di+2], ax
    mov [di+4], ax
    add di, 7
    mov si, 10
%ifdef APP140
    call decimal140
%else
ramDigit:
    mov ax, cx
    xor dx, dx
    div si
    mov cx, ax
    mov ax, bx
    div si
    mov bx, ax
    add dl, 48
    dec di
    mov [di], dl
    or ax, cx
    jne short ramDigit
%endif
    mov dx, ramDigits
    jmp near say

ramA:
    dw 0,0
ramB:
    dw 0,0
ramC:
    dw 0,0
ramOrigin:
    dw 0
ramCeiling:
    dw 0
ramHead:
    dw 0
ramTop:
    dw 0
ramSeen:
    db 0
ramPrev:
    db 0
ramActive:
    db 0
ramBad:
    db 0
ramFound:
    db 0
ramOwner:
    db 0
ramDigits:
    db '       $'
ramCR:
    db 13,10,'$'
ramTitle:
    db 13,10,'DOS RAM in bytes',13,10,'RDPCON still loaded',13,10
    db '        Free    Max',13,10,'$'
ramStartLabel:
    db 'Start$'
ramLiveLabel:
    db 'Live $'
ramEndLabel:
    db 'End  $'
ramSkipped:
    db 'Live      --     --',13,10,'$'
ramUsed:
    db 'Free drop   $'
ramRestored:
    db 'Buffer released.',13,10,'Start = End. OK',13,10,'$'
ramChanged:
    db 'Buffer released.',13,10,'RAM totals changed.',13,10,'$'
ramOutside:
    db 'Buffer outside',13,10,'conventional RAM.',13,10,'Check incomplete.',13,10,'$'
ramNotFree:
    db 'Buffer range not',13,10,'confirmed free.',13,10,'$'
ramUnconfirmed:
    db 'Unknown owner.',13,10,'Check incomplete.',13,10,'$'
ramNoBlock:
    db 'Need 2400 bytes of',13,10,'free DOS memory.',13,10,'$'
ramUnavailable:
    db 'RAM map unavailable',13,10,'Check incomplete.',13,10,'$'
ramReleaseFail:
    db 'DOS release failed.',13,10,'Check incomplete.',13,10,'$'
