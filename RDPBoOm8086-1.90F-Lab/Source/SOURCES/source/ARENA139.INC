; Work area for one foreground command. The 1.38 packet, transfer,
; hash and verifier spans retain their original internal offsets.
; No transfer stays open while the signature is checked.
rx equ work139
rvN equ rx
rxTail equ rx+12
rvNEnd equ rx+256
rvBase equ rvNEnd
rvValue equ rx+512
rvValueEnd equ rx+768
rvTmp equ rvValueEnd
rvTmpEnd equ rx+1282
xfData equ rx+1515
xfHead equ xfData+128
xfType equ xfHead+6
xfNum equ xfHead+7
xfRx equ xfHead+275
xfPayload equ xfRx+12
xfRxMin equ xfRx+19
rsaSignature equ xfRxMin
xfRxLimit equ xfRx+275
dhPacket equ xfRxLimit
dhSource equ dhPacket+6
dhHeader equ dhPacket+14
dhXid equ dhPacket+46
dhChaddr equ dhPacket+70
message equ dhPacket+284
dhSelection equ dhPacket+291
requestTLV equ dhPacket+342
dhRequested equ requestTLV+2
dhChosen equ requestTLV+8

; Aligned word arrays. Keep data separate from the signed package,
; which is allocated beyond the stack by /MAJ.
upBaseHash equ dhPacket+355
upNewHash equ upBaseHash+32
sdLength equ upNewHash+32
sdKptr equ sdLength+2
sdPad equ sdKptr+2
sdPadEnd equ sdPad+64
sdW equ sdPadEnd
sdExpanded equ sdW+192
sdWend equ sdExpanded+64
sdInitial equ sdWend+256
digestBytes equ sdInitial+32

; Local snapshots and serial diagnostics.
plain equ digestBytes+32
frameHead equ plain+64
frameID equ frameHead+6
frameIndex equ frameHead+11
frameBody equ frameHead+16
incoming equ frameBody+135
encodedIP equ incoming+11
rxCRC equ encodedIP+48
incomingEnd equ rxCRC+7
scratchCRC equ incomingEnd
myMAC equ scratchCRC+5
peerMAC equ myMAC+6
candidate equ peerMAC+6
maskCandidate equ candidate+4
gwCandidate equ maskCandidate+4
peerCandidate equ gwCandidate+4
dnsCandidate equ peerCandidate+4
arp equ dnsCandidate+8
arpSource equ arp+6
arpType equ arp+12
arpSender equ arp+22
arpTarget equ arp+38
ping equ arp+60
ipType equ ping+12
ipHeader equ ping+14
echo equ ping+34
acMagic equ echo+26
acPayload equ acMagic+4
measureData equ acPayload+24
measureDigits equ measureData+42
measureEnd equ measureDigits+10
tempMsg equ measureEnd+3
tempServer equ tempMsg+1
tempLease equ tempServer+4
tempMask equ tempLease+4
tempRouter equ tempMask+4
tempDNS equ tempRouter+4
workEnd139 equ tempDNS+8
