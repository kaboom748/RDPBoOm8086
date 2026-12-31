; Standalone asynchronous consent step, 8086 near call. No device I/O.
; DS addresses psState and the existing 32-bit BIOS tick count lanTicks.
; Caller serializes a single connection and supplies trusted local events.
; AL = F0h open, 00h clock, 44h F10 make, C4h F10 break, 01h Esc,
;      F1h commit after restoring the display, F2h connection abandoned.
; AH bits 0..3 = same live owner, authenticated, WAIT acknowledged,
;      same valid display. Bit 4 certifies successful restoration ONLY
;      on commit. Do not forward arbitrary scan bytes as control events.
; Return AL = 0 idle, 1 waiting, 2 armed, 3 early press held, 4 armed
;      press held, 5 local confirmation pending display restoration.
; Terminal AL = 80h READY once, 81h denied, 82h timeout, 83h abandon
;      silently. Caller removes any remaining overlay on all exits.
; AX BX CX DX scratch. Other registers and FLAGS preserved.
psState:
    db 0
psSince:
    dw 0,0
psStep:
    pushf
    cli
    mov bx, psState
    cmp byte [bx], 0
    jne short psActive
    cmp ax, 0x0ff0
    jne short psReport
    mov ax, [lanTicks]
    mov [bx+1], ax
    mov ax, [lanTicks+2]
    mov [bx+3], ax
    inc byte [bx]
    jmp short psReport
psActive:
    ; Never expose a damaged state byte as a terminal READY result.
    cmp byte [bx], 5
    ja short psGone
    cmp al, 0xf2
    je short psGone
    cmp ax, 0x1ff1
    je short psClock
    cmp ah, 15
    je short psClock
    cmp ah, 7
    je short psDeny
psGone:
    mov al, 0x83
    jmp short psEnd
psDeny:
    mov al, 0x81
    jmp short psEnd
psTimeout:
    mov al, 0x82
psEnd:
    xor dx, dx
    mov [bx], dl
    mov [bx+1], dx
    mov [bx+3], dx
    popf
    ret
psReport:
    mov al, [bx]
    popf
    ret
psClock:
    ; Deadline is absolute from open. Repeated WAIT or input cannot renew it.
    mov cx, [lanTicks]
    mov dx, [lanTicks+2]
    sub cx, [bx+1]
    sbb dx, [bx+3]
    jne short psTimeout
    cmp cx, 546
    jae short psTimeout
    cmp al, 1
    je short psDeny
    cmp al, 0xf1
    jne short psKey
    cmp ah, 31
    jne short psDeny
    cmp byte [bx], 5
    jne short psDeny
    mov al, 0x80
    jmp short psEnd
psKey:
    cmp al, 0x44
    jne short psRelease
    cmp byte [bx], 2
    ja short psReport
    add byte [bx], 2
    jmp short psReport
psRelease:
    cmp al, 0xc4
    jne short psTick
    cmp byte [bx], 4
    je short psAdvance
    cmp byte [bx], 3
    jne short psReport
    mov byte [bx], 1
    jmp short psReport
psTick:
    ; Only a display tick can first arm a prompt. A make event alone
    ; cannot advance the timer and grant access in the same visit.
    or al, al
    jne short psReport
    cmp byte [bx], 1
    jne short psReport
    cmp cx, 22
    jb short psReport
psAdvance:
    inc byte [bx]
    jmp short psReport
psEndCode:
