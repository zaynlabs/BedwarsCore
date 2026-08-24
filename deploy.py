import os
import sys
import shutil
import pathlib

# Ensure clean UTF-8 text display in Windows terminal
if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

def remove_old_folder(folder_path: pathlib.Path, folder_name: str):
    """Deletes an old folder before copying the new one."""
    if folder_path.exists():
        print(f"🧹 Removing old {folder_name}...")
        if folder_path.is_dir():
            shutil.rmtree(folder_path, ignore_errors=True)
        else:
            folder_path.unlink(missing_ok=True)

def main():
    print("=" * 55)
    print("🎮 Bedwars Core -> Minecraft Bedrock Installer")
    print("=" * 55)

    # 1. Find the project packs
    current_dir = pathlib.Path(__file__).parent.resolve()
    bp_source = current_dir / "behavior_pack"
    rp_source = current_dir / "resource_pack"

    if not bp_source.exists() or not rp_source.exists():
        print("❌ Error: Could not find the behavior_pack or resource_pack folders!")
        print("👉 Please make sure this script is in your main Bedwars project folder.")
        input("\nPress Enter to exit...")
        sys.exit(1)

    # 2. Find Minecraft's development folder
    appdata = os.environ.get("APPDATA") or r"C:\Users\xaloa\AppData\Roaming"
    minecraft_games_dir = pathlib.Path(appdata) / "Minecraft Bedrock" / "users" / "shared" / "games" / "com.mojang"
    
    dev_bp_folder = minecraft_games_dir / "development_behavior_packs"
    dev_rp_folder = minecraft_games_dir / "development_resource_packs"

    target_bp = dev_bp_folder / "Bedwars_BP"
    target_rp = dev_rp_folder / "Bedwars_RP"

    # Make sure Minecraft folders exist
    dev_bp_folder.mkdir(parents=True, exist_ok=True)
    dev_rp_folder.mkdir(parents=True, exist_ok=True)

    # 3. Clean out old copies first
    print("\n1️⃣  Cleaning up old files...")
    remove_old_folder(target_bp, "Behavior Pack")
    remove_old_folder(dev_bp_folder / "behavior_pack", "Behavior Pack (old name)")
    remove_old_folder(target_rp, "Resource Pack")
    remove_old_folder(dev_rp_folder / "resource_pack", "Resource Pack (old name)")

    # 4. Copy the Behavior Pack
    print("\n2️⃣  Installing Behavior Pack...")
    try:
        shutil.copytree(bp_source, target_bp)
        print("✅ Behavior Pack installed!")
    except Exception as error:
        print(f"❌ Failed to copy Behavior Pack: {error}")

    # 5. Copy the Resource Pack
    print("\n3️⃣  Installing Resource Pack...")
    try:
        shutil.copytree(rp_source, target_rp)
        print("✅ Resource Pack installed!")
    except Exception as error:
        print(f"❌ Failed to copy Resource Pack: {error}")

    # 6. Done!
    print("\n" + "=" * 55)
    print("🎉 All done! Open Minecraft Bedrock and your packs are ready.")
    print("=" * 55)
    
    # Only pause if user launched this directly
    if sys.stdin.isatty():
        input("\nPress Enter to close...")

if __name__ == "__main__":
    main()
