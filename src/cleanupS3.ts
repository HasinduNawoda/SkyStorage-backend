import { PrismaClient } from "@prisma/client";
import { S3Client, ListObjectsV2Command, ListObjectsV2CommandOutput, DeleteObjectCommand } from "@aws-sdk/client-s3";

const db = new PrismaClient();

const s3 = new S3Client({
  region: process.env.OCI_REGION || "us-ashburn-1",
  endpoint: `https://${process.env.OCI_NAMESPACE}.compat.objectstorage.${process.env.OCI_REGION}.oraclecloud.com`,
  credentials: {
    accessKeyId: process.env.OCI_ACCESS_KEY!,
    secretAccessKey: process.env.OCI_SECRET_KEY!,
  },
  forcePathStyle: true,
});

const BUCKET = process.env.OCI_BUCKET || "skystorage-files";

async function cleanOrphanedObjects() {
  console.log(`Scanning bucket: ${BUCKET}...`);
  let isTruncated = true;
  let continuationToken: string | undefined = undefined;
  
  let deletedCount = 0;
  let skippedCount = 0;

  while (isTruncated) {
    const response: ListObjectsV2CommandOutput = await s3.send(
      new ListObjectsV2Command({
        Bucket: BUCKET,
        ContinuationToken: continuationToken,
      })
    );

    const contents = response.Contents || [];
    
    for (const obj of contents) {
      if (!obj.Key) continue;
      
      const dbFile = await db.file.findFirst({
        where: { storageKey: obj.Key }
      });

      if (!dbFile) {
        console.log(`[ORPHAN] Deleting ${obj.Key} from S3...`);
        try {
          await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: obj.Key }));
          deletedCount++;
        } catch (err) {
          console.error(`Failed to delete ${obj.Key}:`, err);
        }
      } else {
        skippedCount++;
      }
    }

    isTruncated = response.IsTruncated ?? false;
    continuationToken = response.NextContinuationToken;
  }

  console.log(`\nCleanup complete!`);
  console.log(`Deleted orphaned objects: ${deletedCount}`);
  console.log(`Skipped active objects: ${skippedCount}`);
}

cleanOrphanedObjects()
  .catch(console.error)
  .finally(() => db.$disconnect());
