import { WaitlistForm } from "@/components/roadmap/WaitlistForm";
import { PublicHeader } from "@/components/ui/PublicHeader";
import { Footer } from "@/components/ui/Footer";
import { RoadmapSection } from "@/components/roadmap/RoadmapSection";

export default function RoadmapPage() {
  return <div className="flex flex-1 flex-col bg-mist"><PublicHeader /><main><RoadmapSection page /><WaitlistForm /></main><Footer /></div>;
}
