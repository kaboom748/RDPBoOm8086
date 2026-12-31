; INIT only. Called with the receive slot closed. Keep the previous
; handlers callable before publishing either new vector.
ltSetup:
    mov ax, 0x3508
    int 0x21
    mov ax, es
    or ax, ax
    je short ltNoTimer
    mov [ltPrior], bx
    mov [ltPrior+2], es
%ifdef APP170H
    mov dx, csSafeTick
%else
    mov dx, ltTick
%endif
    mov ax, 0x2508
    int 0x21
ltNoTimer:
    cmp byte [lanWeb], 1
    jne short ltNoInstall
    mov al, [dosVersion]
    sub al, 5
    cmp al, 1
    ja short ltNoInstall
    mov ax, 0x3516
    int 0x21
    mov ax, es
    or ax, ax
    je short ltNoInstall
    mov [ltOld], bx
    mov [ltOld+2], es
    mov dx, ltPoll
    mov ax, 0x2516
    int 0x21
ltNoInstall:
    ret
