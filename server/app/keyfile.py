"""Automatic encrypted local profiles for the Linux user running Wave."""
import base64
import hashlib
import hmac
import json
import os
import secrets
import stat
from pathlib import Path
from cryptography.fernet import Fernet, InvalidToken
from .providers import ProviderError

MAGIC=b'WAVE2:'

def key_path():
    return Path(os.getenv("XDG_CONFIG_HOME",Path.home()/".config"))/"wave"/"profiles.key"


def machine_box(profile, salt=None):
    path=key_path()
    if salt is None:
        salt=MAGIC+secrets.token_bytes(16-len(MAGIC))
        path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        try:
            fd=os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
        except FileExistsError:
            pass
        else:
            with os.fdopen(fd,'wb') as f:
                f.write(secrets.token_bytes(32))
                f.flush()
                os.fsync(f.fileno())
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW),'rb') as f:
        st=os.fstat(f.fileno())
        key=f.read(33)
    if st.st_uid!=os.getuid() or stat.S_IMODE(st.st_mode)&0o077 or len(key)!=32:
        raise ProviderError("Check the owner of profiles.key and set permissions to 600.")
    sub=hmac.new(key,salt+profile.name.encode(),hashlib.sha256).digest()
    return salt,Fernet(base64.urlsafe_b64encode(sub))


def restore(path):
    if not path.exists():
        return {},None,False
    try:
        blob=path.read_bytes()
        if not blob.startswith(MAGIC):
            return {},None,True
        box=machine_box(path,blob[:16])
        return json.loads(box[1].decrypt(blob[16:])),box,False
    except (InvalidToken,ValueError,OSError,ProviderError):
        return {},None,False
