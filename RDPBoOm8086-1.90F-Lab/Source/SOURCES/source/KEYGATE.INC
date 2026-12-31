; In-memory bench for two ordered links. No transport or device access.
; Only the lab supervisor calls kgStart, kgPause, kgResume and kgStop.
; They have no event IDs. DS=CS, DF=0. AL initial locks at kgStart.
; One guest lifespan. Never recycle a generation. Restart the lab after
; 65535 text epochs. These counters are for sequencing, not authentication.
kgStart:
    mov ah, 4
    xor dl, dl
    jmp short kgNew
kgResume:
    mov ah, 7
    mov dl, 2
kgNew:
    cmp [kbMode], dl
    jne short kgDrop
    mov di, kgEpoch
    mov bx, [di]
    inc bx
    je short kgStop
    mov [di], bx
    mov word [di+2], 0
    jmp short kgEnter
kgPause:
    mov ah, 6
    jmp short kgEnter
kgStop:
    mov ah, 5
kgEnter:
    jmp near kbStep

; BX generation and CX sequence are assigned by the local test harness.
; The event path accepts only down/up/repeat. A missing release must
; never keep Ctrl or Alt down indefinitely. Close on gaps or overflow.
kgEvent:
    cmp byte [kbMode], 1
    jne short kgDrop
    mov di, kgEpoch
    cmp bx, [di]
    jne short kgDrop
    cmp cx, [di+2]
    jb short kgDrop
    jne short kgStop
    or ah, ah
    je short kgStop
    cmp ah, 3
    ja short kgStop
    inc cx
    je short kgStop
    mov [di+2], cx
    jmp short kgEnter
kgDrop:
    ; Return the ordinary ignored-event result through the private
    ; keyboard dispatcher's invalid-action path. No state changes.
    mov ah, 255
    jmp short kgEnter
kgEpoch:
    dw 0
kgNext:
    dw 0
kgEnd:
