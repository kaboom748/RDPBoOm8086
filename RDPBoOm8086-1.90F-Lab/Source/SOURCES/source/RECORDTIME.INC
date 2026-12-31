%ifdef APP170H
fhLatchAck:
    cmp byte [txState], 3
    jne short fhAckEnd
    cmp byte [fhHoldValid], 0
    jne short fhAckEnd
    mov ax, [lanTicks]
    mov [fhHoldMark], ax
    mov byte [fhHoldValid], 1
fhAckEnd:
    ret
%endif
tcpTouch:
    call benchNow
    mov [tcpTime], ax
    mov [tcpTime+2], dx
    ret
