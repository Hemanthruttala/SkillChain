
/**
 * Certificate Database Service
 * Supabase PostgreSQL storage
 */

import supabase from '../config/supabase.js';

// Convert Supabase database columns into the existing frontend format.
const mapCertificate = (row) => {
  if (!row) return null;

  return {
    id: row.id,
    userId: row.user_id,
    studentEmail: row.student?.email || null,
    studentWallet: row.student_wallet,
    achievementType: row.achievement_type,
    fileName: row.file_name,
    fileSize: row.file_size,
    binaryHash: row.binary_hash,
    textFingerprint: row.text_fingerprint,
    metadata: row.metadata || {},
    metadataSource: row.metadata_source,
    metadataConfidence: row.metadata_confidence,
    extractedText: row.extracted_text,
    ipfsCid: row.ipfs_cid,
    status: row.status,
    uploadedAt: row.uploaded_at,
    approvedAt: row.approved_at,
    rejectedAt: row.rejected_at,
    approvedBy: row.approver?.email || null,
    rejectionReason: row.rejection_reason,
    txHash: row.tx_hash
  };
};

// Include the student email and approving verifier email.
const CERTIFICATE_SELECT = `
  *,
  student:profiles!certificates_user_id_fkey(email),
  approver:profiles!certificates_approved_by_fkey(email)
`;

// Find a student's Supabase profile UUID.
const getProfileId = async (email) => {
  const { data, error } = await supabase
    .from('profiles')
    .select('id')
    .eq('email', email)
    .single();

  if (error || !data) {
    throw new Error('Student profile not found');
  }

  return data.id;
};

/**
 * Load all certificates.
 */
export const loadCertificates = async () => {
  const { data, error } = await supabase
    .from('certificates')
    .select(CERTIFICATE_SELECT)
    .order('uploaded_at', { ascending: false });

  if (error) throw error;

  return (data || []).map(mapCertificate);
};

/**
 * Store a certificate analysis.
 */
export const storeCertificate = async (
  analysis,
  studentEmail,
  ipfsCid,
  status = 'pending',
  studentWallet = null
) => {
  const userId = await getProfileId(studentEmail);

  const achievementType = extractAchievementType(
    analysis.metadata
  );

  const record = {
    user_id: userId,
    student_wallet: studentWallet,
    achievement_type: achievementType,
    file_name: analysis.fileName,
    file_size: analysis.fileSize,
    binary_hash: analysis.binaryHash,
    text_fingerprint: analysis.textFingerprint,
    metadata: analysis.metadata || {},
    metadata_source: 'pdf_extraction',
    metadata_confidence: calculateMetadataConfidence(
      analysis.metadata
    ),
    extracted_text: analysis.extractedText,
    ipfs_cid: ipfsCid,
    status,
    uploaded_at: analysis.timestamp || new Date().toISOString()
  };

  const { data, error } = await supabase
    .from('certificates')
    .insert(record)
    .select(CERTIFICATE_SELECT)
    .single();

  if (error) throw error;

  return mapCertificate(data);
};

/**
 * Extract achievement type.
 */
const extractAchievementType = (metadata) => {
  if (!metadata) return 'CERTIFICATE';

  const certName = (
    metadata.certificateName || ''
  ).toLowerCase();

  const issuer = (
    metadata.issuer || ''
  ).toLowerCase();

  const combined = `${certName} ${issuer}`;

  if (combined.includes('hackathon') ||
      combined.includes('hack-a-thon')) {
    return 'HACKATHON';
  }

  if (combined.includes('aws') ||
      issuer.includes('amazon')) {
    return 'AWS_CERT';
  }

  if (combined.includes('internship') ||
      combined.includes('intern')) {
    return 'INTERNSHIP';
  }

  if (combined.includes('google cloud') ||
      combined.includes('gcp')) {
    return 'GCP_CERT';
  }

  if (combined.includes('azure') ||
      combined.includes('microsoft')) {
    return 'AZURE_CERT';
  }

  return 'CERTIFICATE';
};

/**
 * Calculate metadata confidence.
 */
const calculateMetadataConfidence = (metadata) => {
  if (!metadata) return 0;

  const fields = [
    'issuer',
    'certificateName',
    'recipientName',
    'awardDate',
    'certificateID',
    'qualification'
  ];

  const extractedCount = fields.filter(
    field =>
      metadata[field] &&
      metadata[field] !== 'Not detected'
  ).length;

  return Math.round(
    (extractedCount / fields.length) * 100
  );
};

/**
 * Get certificate by ID.
 */
export const getCertificateById = async (id) => {
  const { data, error } = await supabase
    .from('certificates')
    .select(CERTIFICATE_SELECT)
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;

  return mapCertificate(data);
};

/**
 * Get certificates belonging to a student.
 */
export const getCertificatesByStudent = async (studentEmail) => {
  const userId = await getProfileId(studentEmail);

  const { data, error } = await supabase
    .from('certificates')
    .select(CERTIFICATE_SELECT)
    .eq('user_id', userId)
    .order('uploaded_at', { ascending: false });

  if (error) throw error;

  return (data || []).map(mapCertificate);
};

/**
 * Find certificates by binary hash.
 */
export const findByBinaryHash = async (binaryHash) => {
  const { data, error } = await supabase
    .from('certificates')
    .select(CERTIFICATE_SELECT)
    .eq('binary_hash', binaryHash);

  if (error) throw error;

  return (data || []).map(mapCertificate);
};

/**
 * Find certificates by text fingerprint.
 */
export const findByTextFingerprint = async (textFingerprint) => {
  const { data, error } = await supabase
    .from('certificates')
    .select(CERTIFICATE_SELECT)
    .eq('text_fingerprint', textFingerprint);

  if (error) throw error;

  return (data || []).map(mapCertificate);
};

/**
 * Find similar certificates by metadata.
 */
export const findSimilarByMetadata = async (
  metadata,
  similarityThreshold = 70
) => {
  const certificates = await loadCertificates();
  const similar = [];

  certificates.forEach(cert => {
    const certMeta = cert.metadata || {};
    let matches = 0;
    let totalFields = 0;

    const fields = [
      'issuer',
      'certificateName',
      'recipientName',
      'awardDate'
    ];

    fields.forEach(field => {
      if (certMeta[field] || metadata?.[field]) {
        totalFields++;

        if (
          certMeta[field] &&
          metadata?.[field] &&
          String(certMeta[field]).toLowerCase() ===
          String(metadata[field]).toLowerCase()
        ) {
          matches++;
        }
      }
    });

    const similarity = totalFields > 0
      ? Math.round((matches / totalFields) * 100)
      : 0;

    if (similarity >= similarityThreshold) {
      similar.push({
        certificate: cert,
        similarity
      });
    }
  });

  return similar.sort(
    (a, b) => b.similarity - a.similarity
  );
};

/**
 * Get pending certificates.
 */
export const getPendingCertificates = async () => {
  const { data, error } = await supabase
    .from('certificates')
    .select(CERTIFICATE_SELECT)
    .eq('status', 'pending')
    .order('uploaded_at', { ascending: false });

  if (error) throw error;

  return (data || []).map(mapCertificate);
};

/**
 * Approve a certificate.
 */
export const approveCertificate = async (id, approvedBy) => {
  const verifierId = await getProfileId(approvedBy);

  const { data, error } = await supabase
    .from('certificates')
    .update({
      status: 'approved',
      approved_at: new Date().toISOString(),
      approved_by: verifierId
    })
    .eq('id', id)
    .select(CERTIFICATE_SELECT)
    .maybeSingle();

  if (error) throw error;

  return mapCertificate(data);
};

/**
 * Reject a certificate.
 */
export const rejectCertificate = async (
  id,
  reason,
  rejectedBy
) => {
  const { data, error } = await supabase
    .from('certificates')
    .update({
      status: 'rejected',
      rejected_at: new Date().toISOString(),
      rejection_reason: reason
    })
    .eq('id', id)
    .select(CERTIFICATE_SELECT)
    .maybeSingle();

  if (error) throw error;

  return mapCertificate(data);
};

/**
 * Get approved certificates.
 */
export const getApprovedCertificates = async () => {
  const { data, error } = await supabase
    .from('certificates')
    .select(CERTIFICATE_SELECT)
    .eq('status', 'approved');

  if (error) throw error;

  return (data || []).map(mapCertificate);
};

/**
 * Check whether a binary hash exists.
 */
export const certificateHashExists = async (binaryHash) => {
  const certificates = await findByBinaryHash(binaryHash);

  return certificates.length > 0;
};

/**
 * Delete a certificate.
 */
export const deleteCertificate = async (id) => {
  const { data, error } = await supabase
    .from('certificates')
    .delete()
    .eq('id', id)
    .select(CERTIFICATE_SELECT)
    .maybeSingle();

  if (error) throw error;

  return mapCertificate(data);
};

/**
 * Get all certificates for admin view.
 */
export const getAllCertificates = async () => {
  return await loadCertificates();
};
