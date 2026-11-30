package com.daqyou.coinflip;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/** 极简文件提供者：把 App 私有目录里下载好的 APK 以 content:// 形式交给系统安装器。
 *
 *  Android 7.0 起不允许用 file:// 跨进程共享文件（会抛 FileUriExposedException），
 *  标准做法是用 androidx 的 FileProvider；这里为了保持"零依赖、不引 Kotlin"自己实现，
 *  只需要 openFile + query 两项能力。
 *
 *  权限靠 provider 的 grantUriPermissions + Intent.FLAG_GRANT_READ_URI_PERMISSION 临时授予。 */
public class ApkProvider extends ContentProvider {

    private File baseDir() {
        Context c = getContext();
        if (c == null) return null;
        File d = c.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (d == null) d = new File(c.getFilesDir(), "downloads");
        return d;
    }

    private File fileFor(Uri uri) {
        String name = uri.getLastPathSegment();
        // 防目录穿越
        if (name == null || name.isEmpty() || name.contains("/") || name.contains("..")) return null;
        File dir = baseDir();
        if (dir == null) return null;
        File f = new File(dir, name);
        return f.exists() ? f : null;
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = fileFor(uri);
        if (f == null) throw new FileNotFoundException(String.valueOf(uri));
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    /** 安装器会查询文件名和大小用于展示 */
    @Override
    public Cursor query(Uri uri, String[] projection, String selection,
                        String[] selectionArgs, String sortOrder) {
        File f = fileFor(uri);
        if (f == null) return null;
        MatrixCursor cursor = new MatrixCursor(
            new String[]{ OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE });
        cursor.addRow(new Object[]{ f.getName(), f.length() });
        return cursor;
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
