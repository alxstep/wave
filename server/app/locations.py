"""One stable Linux data directory across releases. Import legacy installations once."""
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile


def database(root):
    return root / "catalog.sqlite3"


def import_old(old, target):
    from .worker import writer_lock
    target.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    if target.exists() and any(target.iterdir()):
        raise RuntimeError("Destination directory is not empty. Check WAVE_DATA.")
    with writer_lock(old), tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        tmp=Path(tmp)
        with sqlite3.connect(database(old).as_uri()+"?mode=ro",uri=True) as src, sqlite3.connect(database(tmp)) as dst:
            src.backup(dst)
            for (name,) in dst.execute("SELECT path FROM files"):
                rel=Path(name)
                if rel.is_absolute() or '..' in rel.parts or rel.parts[0]!='market' or rel.suffix!='.parquet':
                    raise ValueError("Unexpected market data path")
                path=old/rel
                if not path.resolve().is_relative_to(old):
                    raise ValueError("File outside the data directory")
                (tmp/rel).parent.mkdir(parents=True,exist_ok=True)
                try:
                    # Published batches are immutable and remain visible if either installation is removed.
                    os.link(path,tmp/rel,follow_symlinks=True)
                except OSError:
                    shutil.copy2(path,tmp/rel)
        for name in ('.schwab-v1.enc','.alpaca-v1.enc'):
            if (old/name).is_file():
                shutil.copy2(old/name,tmp/name)
                (tmp/name).chmod(0o600)
        os.replace(tmp,target)


def resolve_data(server, legacy=None):
    server=Path(server).resolve()
    explicit=os.getenv('WAVE_DATA') or os.getenv('VOLNA_DATA')
    target=Path(os.getenv('XDG_DATA_HOME',Path.home()/'.local/share'))/'wave'/'data'
    if explicit and not legacy:
        return Path(explicit).expanduser().resolve()
    target=target.expanduser().resolve()
    if database(target).is_file():
        if legacy:
            raise RuntimeError("A Wave database already exists. Automatic overwrite is disabled.")
        return target
    if legacy:
        old=Path(legacy).expanduser().resolve()
        if not database(old).is_file():
            raise RuntimeError("No catalog.sqlite3 found in the specified directory.")
    else:
        parent=server.parent.parent
        choices=[server/'data',server.parent/'data',parent/'VolnaServer/data']
        for pattern in ('Volna*/server/data','Wave*/server/data','VolnaServer*/data'):
            choices.extend(parent.glob(pattern))
        found=sorted({p.resolve() for p in choices if database(p).is_file() and p.resolve()!=target})
        if not found:
            return target
        if len(found)>1:
            raise RuntimeError("Multiple databases found. Run bash server/start.sh --import-data PATH\n"+
                               "\n".join(map(str,found)))
        old=found[0]
    print("Importing history from",old,flush=True)
    import_old(old,target)
    return target
