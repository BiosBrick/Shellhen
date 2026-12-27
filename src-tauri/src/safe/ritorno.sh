mv "$P" "$D/torno" 2>/dev/null || exit 0
# The app may be writing the file right now: it finishes first, then the old one comes back.
n=0
while [ -e "$D/scrivo" ] && [ $n -lt 15 ]; do sleep 1; n=$((n+1)); done
umask 077
{
systemctl stop shellhen-modifica.service
systemctl stop $U.timer
put || { sleep 2; put; }
} >"$D/registro" 2>&1 </dev/null
if [ $? = 0 ]; then mark tornato; rm -rf "$D"; else mv "$D" "$D-guasto.$id"; fi
exit 0
