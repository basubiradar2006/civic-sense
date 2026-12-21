# CivicPulse pothole review

## Correcting a missed boundary

Open the complaint's pothole review and select **Click to outline**. Click inside the
damage on the right, then inside any missed sections of the same connected region.
Review the preview, undo points as needed and select **Save outline**. A saved
outline belongs to the original evidence photo. Replacing it does not change
severity or the source image. Select **YOLO** to compare the raw prediction.
Water can hide the edge and depth. Calibrate centimetres only with a known
reference on the road plane.

Guided selection uses optional MobileSAM weights next to best.pt. On another
Windows checkout, run this from the repository root after YOLO setup.

    curl.exe -fL https://raw.githubusercontent.com/ChaoningZhang/MobileSAM/master/weights/mobile_sam.pt -o .local-data/yolo/mobile_sam.pt

The worker verifies the pinned SHA-256 before loading. For Docker, mount the
same file read-only at /service/mobile_sam.pt. Manual tracing and YOLO can run
without MobileSAM. The database needs a nullable JSON column named outline on
evidence (PostgreSQL jsonb). The local Hibernate update setting creates it.

## Run locally

The service runs separately from Spring. Keep the model process open while reviewing.
On this Windows checkout the weights and additional packages are under .local-data/yolo.
Use this command from the project root to start the service when it is stopped.

    .\vision\start.ps1

For a fresh checkout, install Python 3.12 or 3.13 and use an isolated environment.

    python -m venv vision/.venv
    .\vision\.venv\Scripts\python.exe -m pip install -r vision/requirements.txt
    .\vision\start.ps1

On Linux, install the same requirements in a virtual environment and from vision run
python weights.py followed by python -m uvicorn server:app --host 127.0.0.1 --port 8091 --limit-concurrency 8 --no-access-log.
The first setup downloads the [publisher checkpoint](https://huggingface.co/keremberke/yolov8s-pothole-segmentation/blob/main/best.pt).
The script verifies its pinned SHA-256 before model loading. Review the weights, dataset and Ultralytics licensing before distribution or production deployment.

GET http://127.0.0.1:8091/health returns the model name. Start the React and Spring applications as usual.
CIVIC_VISION_URL overrides the Spring service address. Compose uses http://vision:8091 on the internal network.
Keep this unauthenticated inference port private. Only the authenticated officer routes should be exposed.
The service receives photo bytes, which may include embedded metadata. It returns polygons, dimensions
in pixels and scores. A process-local cache holds up to 128 results by image digest.

## Review

1. Select a Pothole or Road Damage issue in the officer dashboard. Open **Review potholes with YOLO**.
   Analysis starts on opening. Use private JPEG, PNG or WebP evidence. Videos and legacy external URLs
   require manual review. Migrate legacy images into private storage before automated analysis.
2. Match the numbered outline to the damage. Each detection has a confidence and pixel area.
   The 0.35 confidence cutoff and 30-instance limit are initial settings for local evaluation.
3. Where a rectangle of known physical size is visible next to the damage on the same road plane,
   mark its four corners in cyclic order on the original, starting along the known width edge.
   Enter its width and height in centimetres. The perspective transform estimates the shorter
   and longer dimensions of an oriented enclosure and the projected area of the selected outline.
   Results are sensitive to corner placement, distortion, reference distance and uneven ground.
   Without a reference use field measurements or request an inspection. Never infer depth from a mask.
4. Review one pothole at a time. Confirm the width, measured depth and position refer to the same hole.
   A manual width overrides the estimate. Blank measurement inputs preserve recorded values unless
   the approved calibrated width replaces the earlier width. Use the existing full review form to
   clear old values. A note is required. The officer review stores the approved evidence and
   calibration details in the review reason. Each complaint has one current hazard assessment.
   Width, depth and position enter the existing weighted rules. Length, area and confidence are advisory.
   Field inspection requests add an event to complaint history. They do not dispatch external messages.
5. Work photos are analysed in newest-first order. Select each photo for side-by-side comparison.
   A remaining detection is a prompt to inspect. Changes in pose, shadows or framing can explain
   mismatches. No automated action approves, resolves or reopens a repair. Close the panel and use
   the existing sign-off or send-back action. Refresh analysis after additional uploads.

## Verification

For a live Spring integration test, start the model and set CIVIC_VISION_SAMPLE to the absolute
path of a JPEG containing a detectable pothole. Run mvnw.cmd test from civic_sense_backend.
The H2 test reuses the sample as repair evidence to exercise the remaining-damage case.
Without the variable the live test is skipped. The local sample used for development comes from the
[publisher test split](https://huggingface.co/datasets/keremberke/pothole-segmentation/tree/main/data).
The frontend tests cover perspective correction, invalid reference geometry and repair flags.
Validate against local roads, measured dimensions and actual repair pairs before operational rollout.
