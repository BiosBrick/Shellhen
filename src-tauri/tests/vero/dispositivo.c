/* La libreria di un dispositivo di sicurezza finto, per ssh-keygen e ssh-agent veri. Non sa fare niente:
   passa ogni richiesta alla prova, che fa da dispositivo, e riporta la risposta. L'interfaccia è quella
   descritta in PROTOCOL.u2f di OpenSSH. SOCK e VERSION li dà chi compila. */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

struct enrolled {
	uint8_t flags;
	uint8_t *public_key; size_t public_key_len;
	uint8_t *key_handle; size_t key_handle_len;
	uint8_t *signature; size_t signature_len;
	uint8_t *attestation_cert; size_t attestation_cert_len;
	uint8_t *authdata; size_t authdata_len;
};
struct signed_ {
	uint8_t flags;
	uint32_t counter;
	uint8_t *sig_r; size_t sig_r_len;
	uint8_t *sig_s; size_t sig_s_len;
};

static int all(int s, void *b, size_t n) {
	for (ssize_t r; n; b = (char *)b + r, n -= r)
		if ((r = read(s, b, n)) <= 0) return -1;
	return 0;
}
static void put(int s, const void *b, size_t n) {
	uint8_t l[4] = { n >> 24, n >> 16, n >> 8, n };
	if (write(s, l, 4) != 4 || write(s, b, n) != (ssize_t)n) return;
}
static uint8_t *get(int s, size_t *n) {
	uint8_t l[4], *b;
	if (all(s, l, 4)) return NULL;
	*n = (size_t)l[0] << 24 | l[1] << 16 | l[2] << 8 | l[3];
	b = calloc(1, *n + 1);
	return all(s, b, *n) ? NULL : b;
}
/* Zero, o l'errore scelto dalla prova: -2 non lo sa fare, -3 PIN, -4 non c'è. */
static int ask(char op, uint32_t alg, const char *pin, const uint8_t *data, size_t len, int *s) {
	struct sockaddr_un a = { .sun_family = AF_UNIX };
	uint8_t head[2] = { op, alg }, code;
	strncpy(a.sun_path, SOCK, sizeof a.sun_path - 1);
	*s = socket(AF_UNIX, SOCK_STREAM, 0);
	if (connect(*s, (struct sockaddr *)&a, sizeof a)) return -4;
	put(*s, head, 2);
	put(*s, pin ? pin : "", pin ? strlen(pin) : 0);
	put(*s, data, len);
	return all(*s, &code, 1) ? -1 : -(int)code;
}

uint32_t sk_api_version(void) { return VERSION; }

int sk_enroll(uint32_t alg, const uint8_t *challenge, size_t len, const char *application, uint8_t flags,
    const char *pin, void **options, struct enrolled **out) {
	int s, r = ask('E', alg, pin, challenge, len, &s);
	(void)application; (void)options;
	if (!r) {
		struct enrolled *e = calloc(1, sizeof *e);
		e->flags = flags;
		e->public_key = get(s, &e->public_key_len);
		e->key_handle = get(s, &e->key_handle_len);
		e->signature = calloc(1, e->signature_len = 64);
		*out = e;
	}
	close(s);
	return r;
}

int sk_sign(uint32_t alg, const uint8_t *data, size_t len, const char *application, const uint8_t *handle,
    size_t handle_len, uint8_t flags, const char *pin, void **options, struct signed_ **out) {
	int s, r = ask('S', alg, pin, data, len, &s);
	(void)application; (void)handle; (void)handle_len; (void)options;
	if (!r) {
		struct signed_ *e = calloc(1, sizeof *e);
		e->flags = flags;
		e->counter = 7;
		e->sig_r = get(s, &e->sig_r_len);
		e->sig_s = get(s, &e->sig_s_len);
		*out = e;
	}
	close(s);
	return r;
}

int sk_load_resident_keys(const char *pin, void **options, void ***keys, size_t *n) {
	(void)pin; (void)options; (void)keys; (void)n;
	return -2;
}
