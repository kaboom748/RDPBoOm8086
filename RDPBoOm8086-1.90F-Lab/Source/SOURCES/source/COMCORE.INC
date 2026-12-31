; The dedicated serial build has no Ethernet/TCP, DHCP, HTTP or
; resident update service. Preserve shared viewer state and input gates.
tcpForget:
    mov byte [tcpState], 0
    jmp near vwClear
tcpInvalid:
    jmp near skDrop
tcpLiveSend:
    jmp near skSend
tcpSingle:
    jmp near skLast
tcpOnlyAck:
pfNormalTCP:
    ; skVisit handles all serial retries at the next visit.
    ret
ltLeaseValid:
    ; If leaseState ever becomes nonzero in this build, reject it.
    clc
    ret
umUnmask:
    ; The common decoder has already staged unmasked coordinates.
    movsw
    movsw
    movsw
    lodsw
    stosw
    xor cx, cx
    ret
%include "RECORDTIME.INC"
%include "INORDER.INC"
tcpState:
    db 0
tcpCtlUsed:
    dw 0
tcpTime:
    dw 0,0
tcpUsed:
    dw 0
umMode:
    db 0
wsKeyText:
    times 32 db 0
