import React, { useState } from 'react';
import { ArrowUpRight, Building2, Users } from 'lucide-react';
import type { RoomType } from '../types/booking.ts';

interface RoomShowcaseProps {
  onSelectRoomForBooking: (room: RoomType) => void;
}

interface RoomCardData {
  room: RoomType;
  title: string;
  capacity: string;
  suitability: string;
  description: string;
  layouts?: string;
  imageUrl: string;
  imageAlt: string;
}

const ROOMS: RoomCardData[] = [
  {
    room: 'Komunal Area',
    title: 'Komunal Area',
    capacity: 'Maks. 75 pax',
    suitability: 'Workshop · Seminar · Talkshow · Hackathon',
    description:
      'Area terbuka yang luas dan fleksibel untuk acara komunitas, konferensi mini, maupun demo day startup dengan pilihan tata letak kursi dan meja sesuai kapasitas peserta.',
    layouts:
      'Kapasitas per layout: Classroom (meja & kursi) maks. 35 pax · U shape (meja & kursi) maks. 20 pax · Hanya kursi maks. 75 pax.',
    imageUrl: '/assets/aistudio/GSIHMLG_-_Photo_Area_2_47e2b12d.webp',
    imageAlt: 'Foto interior Komunal Area Garuda Spark Innovation Hub Malang',
  },
  {
    room: 'Meeting Room',
    title: 'Meeting Room',
    capacity: 'Maks. 10 pax',
    suitability: 'Client Meeting · Diskusi Privat · FGD',
    description:
      'Ruang pertemuan tertutup berdinding kaca dengan meja dan kursi yang ergonomis, dilengkapi smart TV, dirancang untuk pertemuan klien dan rapat tim hingga 10 orang.',
    imageUrl: '/assets/aistudio/GSIHMLG_-_Photo_Area_3_996759cd.webp',
    imageAlt: 'Foto interior Meeting Room Garuda Spark Innovation Hub Malang',
  },
];

function RoomImage({ src, alt, title }: { src: string; alt: string; title: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gsih-gradient text-white p-6 text-center">
        <Building2 className="h-10 w-10 text-[#ECBC1E] mb-2" />
        <p className="font-display text-lg font-bold">{title}</p>
        <p className="text-xs text-sky-100 mt-1">Garuda Spark Innovation Hub Malang</p>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="aspect-[4/3] w-full object-cover"
    />
  );
}

export function RoomShowcase({ onSelectRoomForBooking }: RoomShowcaseProps) {
  return (
    <section id="ruangan" className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-14">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-5">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Ruangan di Garuda Spark Malang
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Pilih ruangan sesuai kapasitas peserta dan format kegiatan Anda. Tersedia juga opsi All Area untuk penggunaan seluruh ruang secara bersamaan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSelectRoomForBooking('All Area')}
          className="inline-flex min-h-[44px] items-center gap-1.5 self-start sm:self-auto rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 transition-colors hover:border-[#006DB0] hover:text-[#006DB0] whitespace-nowrap shrink-0"
        >
          <span>Booking All Area (Komunal + Meeting)</span>
          <ArrowUpRight className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {ROOMS.map((item) => (
          <article
            key={item.room}
            className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white"
          >
            <RoomImage src={item.imageUrl} alt={item.imageAlt} title={item.title} />

            <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                    {item.title}
                  </h3>
                  <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#006DB0] tabular-nums">
                    <Users className="h-4 w-4" />
                    <span>Kapasitas {item.capacity}</span>
                  </div>
                </div>

                <p className="mt-1.5 text-xs font-medium text-slate-500">
                  {item.suitability}
                </p>

                <p className="mt-3 text-sm leading-relaxed text-slate-700">
                  {item.description}
                </p>

                {item.layouts && (
                  <p className="mt-3 text-xs font-medium text-slate-600 border-t border-slate-100 pt-3">
                    {item.layouts}
                  </p>
                )}
              </div>

              <div className="mt-5 pt-2">
                <button
                  type="button"
                  onClick={() => onSelectRoomForBooking(item.room)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#006DB0] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#00588F] active:scale-[0.98]"
                >
                  <span>Booking {item.title}</span>
                  <ArrowUpRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
